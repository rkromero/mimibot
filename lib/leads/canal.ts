/**
 * De dónde vino cada lead (`leads.customFields.canal_origen`):
 *  - formulario web: lo detecta la web (cotizar.js) y lo manda en el envío;
 *  - chat directo de WhatsApp: el webhook, según si Meta informa un anuncio;
 *  - reserva directa en Calendly: lib/leads/reunion.ts.
 * Se cuelga como etiqueta para verlo en la tarjeta. El detalle (campaña,
 * anuncio, gclid, página de entrada) queda también en customFields.
 */
export const TAG_POR_CANAL = {
  'Meta Ads': 'canal-meta-ads',
  'Google Ads': 'canal-google-ads',
  'Facebook': 'canal-facebook',
  'Instagram': 'canal-instagram',
  'Facebook o Instagram': 'canal-facebook-o-instagram',
  'Buscador': 'canal-buscador',
  'Directo': 'canal-directo',
  'WhatsApp directo': 'canal-whatsapp',
  'Calendly directo': 'canal-calendly',
  'Otro': 'canal-otro',
} as const

export type Canal = keyof typeof TAG_POR_CANAL
export const CANALES = Object.keys(TAG_POR_CANAL) as [Canal, ...Canal[]]

export function canalDeCampos(campos: unknown): Canal | null {
  const c = (campos as Record<string, unknown> | null)?.['canal_origen']
  return typeof c === 'string' && Object.hasOwn(TAG_POR_CANAL, c) ? (c as Canal) : null
}

export function tagCanal(campos: unknown): string | null {
  const canal = canalDeCampos(campos)
  return canal ? TAG_POR_CANAL[canal] : null
}

/** Datos que Meta agrega al primer mensaje cuando el chat se abre desde un anuncio o publicación. */
export type ReferralWhatsapp = {
  source_type?: string
  source_id?: string
  source_url?: string
  headline?: string
  ctwa_clid?: string
}

/** Claves de origen que se heredan cuando la misma persona vuelve con un lead nuevo. */
const CAMPOS_ORIGEN = [
  'canal_origen', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'gclid', 'gbraid', 'wbraid', 'fbclid', 'referente', 'pagina_entrada',
  'anuncio_id', 'anuncio_titulo', 'anuncio_url', 'ctwa_clid',
]

/**
 * Origen de un lead que entra por WhatsApp. Si vuelve a escribir alguien que ya
 * tuvo un lead y no llega desde un anuncio, conserva el origen de aquel: esa
 * fuente fue la que lo trajo.
 */
export function origenWhatsapp(referral: ReferralWhatsapp | undefined, camposPrevios?: unknown): Record<string, unknown> {
  if (referral) {
    const datos: Record<string, string | undefined> = {
      canal_origen: referral.source_type === 'ad' ? 'Meta Ads' : 'Facebook o Instagram',
      anuncio_id: referral.source_id,
      anuncio_titulo: referral.headline,
      anuncio_url: referral.source_url,
      ctwa_clid: referral.ctwa_clid,
    }
    return Object.fromEntries(Object.entries(datos).filter(([, v]) => v).map(([k, v]) => [k, v!.slice(0, 500)]))
  }
  if (canalDeCampos(camposPrevios)) {
    const previos = camposPrevios as Record<string, unknown>
    return Object.fromEntries(CAMPOS_ORIGEN.filter((k) => previos[k] != null).map((k) => [k, previos[k]]))
  }
  return { canal_origen: 'WhatsApp directo' }
}

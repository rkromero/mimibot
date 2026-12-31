/**
 * De dónde vino cada lead (`leads.customFields.canal_origen`):
 *  - formulario web: lo detecta la web (cotizar.js) y lo manda en el envío;
 *  - chat de WhatsApp: el webhook, según si Meta informa un anuncio o si el
 *    mensaje trae la referencia del botón de la web (ver separarRefWeb);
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

/** Etiqueta de los leads que escribieron desde un botón de WhatsApp de la web. */
export const TAG_BOTON_WEB = 'boton-whatsapp-web'

/** Códigos de la referencia que agrega la web (CODIGO_CANAL en cotizar.js de alipro-web). */
const CANAL_POR_CODIGO: Record<string, Canal> = {
  GA: 'Google Ads', MA: 'Meta Ads', FB: 'Facebook', IG: 'Instagram',
  FI: 'Facebook o Instagram', BU: 'Buscador', DI: 'Directo', OT: 'Otro',
}

export type RefWeb = { canal: Canal; campania?: string }

/**
 * Los botones de WhatsApp de la web agregan "[Ref. web: GA busqueda-fason]" al
 * mensaje. Devuelve el origen y el texto sin la referencia, que es lo que se
 * guarda: ni el equipo ni el bot necesitan verla.
 */
export function separarRefWeb(texto: string | null): { texto: string | null; ref: RefWeb | null } {
  const m = texto?.match(/[ \t]*\[Ref\. web: ([A-Z]{2})(?: ([^\]\n]{1,100}))?\]/)
  if (!texto || !m) return { texto, ref: null }
  const campania = m[2]?.trim()
  return {
    texto: texto.replace(m[0], '').trim(),
    ref: { canal: CANAL_POR_CODIGO[m[1]!] ?? 'Otro', ...(campania ? { campania } : {}) },
  }
}

/** Claves de origen que se heredan cuando la misma persona vuelve con un lead nuevo. */
const CAMPOS_ORIGEN = [
  'canal_origen', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'gclid', 'gbraid', 'wbraid', 'fbclid', 'referente', 'pagina_entrada',
  'anuncio_id', 'anuncio_titulo', 'anuncio_url', 'ctwa_clid',
]

/**
 * Origen de un lead que entra por WhatsApp. Si vuelve a escribir alguien que ya
 * tuvo un lead y no llega desde un anuncio ni desde una visita identificada a la
 * web, conserva el origen de aquel: esa fuente fue la que lo trajo.
 */
export function origenWhatsapp(
  referral: ReferralWhatsapp | undefined,
  camposPrevios?: unknown,
  refWeb?: RefWeb | null,
): Record<string, unknown> {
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
  const entrada = refWeb ? { entrada: 'Botón de WhatsApp de la web' } : {}
  if (refWeb && refWeb.canal !== 'Directo') {
    return { canal_origen: refWeb.canal, ...(refWeb.campania ? { utm_campaign: refWeb.campania } : {}), ...entrada }
  }
  if (canalDeCampos(camposPrevios)) {
    const previos = camposPrevios as Record<string, unknown>
    return { ...Object.fromEntries(CAMPOS_ORIGEN.filter((k) => previos[k] != null).map((k) => [k, previos[k]])), ...entrada }
  }
  return { canal_origen: refWeb ? 'Directo' : 'WhatsApp directo', ...entrada }
}

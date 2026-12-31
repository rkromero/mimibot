/**
 * Propuesta automática al calificar: qué le pedimos al bot que deje en el
 * [RESUMEN] (cantidad, gramaje, packaging) y cómo se lee después. Sin DB,
 * testeable. La creación en sí está en bot-propuesta.ts.
 */
import type { PackagingCotizacion } from '@/lib/cotizador/calculo'

export const GRAMAJE_DEFAULT_BOT = 60

/** Tope de propuestas que se arman juntas cuando pide varios gramajes. */
export const MAX_GRAMAJES_POR_COTIZACION = 3

export type DatosCotizacionBot = {
  cantidad: number
  gramaje: number
  /**
   * Si pidió cotizar en más de un gramaje (ej. 60 y 70 g): los demás, en
   * orden. Se arma una propuesta (un PDF) por gramaje, así queda el trackeo.
   */
  otrosGramajes?: number[]
  packaging: PackagingCotizacion
  /** Aclaraciones para la nota interna (gramaje por defecto, packaging asumido) */
  supuestos: string[]
}

export type ResultadoExtraccion =
  | { ok: true; datos: DatosCotizacionBot }
  | { ok: false; motivo: string }

/**
 * Lo que el formulario del landing ya dijo sobre el pedido (ficha del lead):
 * volumen (suele ser un rango, ej. "300 a 1.000 u./mes") y packaging. Sirve
 * de respaldo cuando el bot no lo deja en el [RESUMEN].
 */
export type DatosFormularioLead = {
  cantidad: string | null
  packaging: string | null
}

const CLAVES_CANTIDAD = ['cantidad', 'volumen', 'volumen_mensual', 'volumenMensual', 'unidades']
const CLAVES_PACKAGING = ['packaging', 'envasado', 'envase', 'empaque']

function textoDe(campos: Record<string, unknown>, claves: readonly string[]): string | null {
  for (const k of claves) {
    const v = campos[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number' && v > 0) return String(v)
  }
  return null
}

/**
 * Lee cantidad y packaging de la ficha: primero los campos extra que guardó
 * el intake (customFields), si no, las líneas "Volumen mensual: ..." /
 * "Packaging: ..." del resumen del formulario que quedó en las notas.
 */
export function datosFormularioLead(
  customFields: unknown,
  notes: string | null | undefined,
): DatosFormularioLead {
  const campos = (customFields && typeof customFields === 'object' ? customFields : {}) as Record<string, unknown>
  let cantidad = textoDe(campos, CLAVES_CANTIDAD)
  let packaging = textoDe(campos, CLAVES_PACKAGING)
  if (notes?.trim()) {
    if (!cantidad) cantidad = leerLinea(notes, /^\s*(?:volumen(?: mensual| estimado)?|cantidad(?: estimada)?)\s*:\s*(.+?)\s*$/im)
    if (!packaging) packaging = leerLinea(notes, /^\s*(?:packaging|envasado|envase)\s*:\s*(.+?)\s*$/im)
  }
  return { cantidad, packaging }
}

/**
 * Sección del system prompt: qué necesita el cotizador y cómo dejarlo en el
 * [RESUMEN] con formato fijo (igual que "Empresa: ..."). Si el formulario ya
 * trajo volumen / packaging, el bot los usa en vez de volver a preguntar.
 */
export function armarSeccionCotizacion(
  gramajesDisponibles: readonly number[],
  gramajeDefault: number = GRAMAJE_DEFAULT_BOT,
  formulario: DatosFormularioLead | null = null,
): string {
  const gramajes = [...new Set(gramajesDisponibles)].sort((a, b) => a - b)
  const ejemploVarios = gramajes.length >= 2 ? `${gramajes[0]} g y ${gramajes[1]} g` : '60 g y 70 g'
  const opciones = gramajes.length > 0 ? gramajes.map((g) => `${g} g`).join(', ') : `${gramajeDefault} g`
  const cantidadForm = formulario?.cantidad?.trim()
  const packagingForm = formulario?.packaging?.trim()
  const lineaCantidad = cantidadForm
    ? `- Cantidad de alfajores: en el formulario puso "${cantidadForm}". Eso vale como cantidad, NO la vuelvas a preguntar. ` +
      'Si es un rango, confirmá UNA sola vez con cuántos arrancaría; si no precisa un número, usá el número más chico del rango.'
    : '- Cantidad de alfajores del pedido (un número). Si no la dijo, preguntala.'
  const lineaPackaging = packagingForm
    ? `- Packaging: en el formulario eligió "${packagingForm}". Dalo por sabido, no lo vuelvas a preguntar (cristal = flow pack transparente sin impresión; personalizado = bobina impresa con su marca).`
    : '- Packaging: cristal (flow pack transparente, sin impresión) o personalizado (bobina impresa con su marca). Si no lo dijo, preguntalo una vez.'
  return [
    '## Datos para cotizar',
    'La propuesta por escrito se arma sola con cantidad, packaging y gramaje. Antes de cerrar asegurate de tener los dos primeros:',
    lineaCantidad,
    `- Gramaje por alfajor: es ${gramajeDefault} g salvo que el cliente pida otro. NO lo preguntes, no digas que hay otros y no listes ` +
      'opciones por tu cuenta: si no habló del tema, seguí con los demás datos y poné "Gramaje: -" en el [RESUMEN]. ' +
      'Esta regla reemplaza cualquier otra indicación sobre gramajes.',
    `- Solo si el cliente habla del gramaje, peso o tamaño (pregunta cuáles hay o pide uno): los que se pueden cotizar son ${opciones}. ` +
      `Si pide uno que no está, decile cuáles hay. Si pide precio en más de un gramaje (por ejemplo ${ejemploVarios}), cotizamos ` +
      `cada uno: le llega una propuesta por cada gramaje (hasta ${MAX_GRAMAJES_POR_COTIZACION}).`,
    '- No ofrezcas varias cantidades por tu cuenta ni prometas otras opciones que no sean estas.',
    lineaPackaging,
    'En el bloque [RESUMEN] final incluí SIEMPRE estas tres líneas, cada una en su renglón y con este formato exacto:',
    'Cantidad: <número de alfajores> (o "Cantidad: -" si no la dijo)',
    `Gramaje: <número en gramos> (o "Gramaje: -" si no lo dijo; si pidió varios, separados por coma: "Gramaje: ${ejemploVarios.replace(/ g/g, '').replace(' y ', ', ')}")`,
    'Packaging: cristal | personalizado (o "Packaging: -" si no lo dijo)',
  ].join('\n')
}

const VACIO = new Set(['', '-', '--', '—', 'no', 'n/a', 'na', 'no dijo', 'no lo dijo', 'no indica', 'no especificado', 'no especificada', 'sin datos', 'a definir', 'a confirmar', 'nd', 'n.d.'])

function leerLinea(resumen: string, campo: RegExp): string | null {
  const m = campo.exec(resumen)
  if (!m) return null
  const valor = m[1]!.replace(/^["'“”]+|["'“”.]+$/g, '').replace(/\s+/g, ' ').trim()
  return VACIO.has(valor.toLowerCase()) ? null : valor
}

const RE_CANTIDAD = /^\s*[-*•]?\s*cantidad(?:\s*(?:de alfajores|estimada|aproximada|inicial|por pedido|mensual|del pedido))?\s*:\s*(.+?)\s*$/im
const RE_GRAMAJE = /^\s*[-*•]?\s*(?:gramaje|peso)(?:\s*por alfajor)?\s*:\s*(.+?)\s*$/im
const RE_PACKAGING = /^\s*[-*•]?\s*(?:packaging|envase|envoltorio|empaque)\s*:\s*(.+?)\s*$/im

/**
 * Primer número entero de un texto, tolerando separador de miles ("2.000",
 * "2 000"), "2k", "2 mil" y "2000 unidades". En un rango ("500 a 1000") toma
 * el primero. Devuelve null si no hay número.
 */
export function parsearCantidad(texto: string | null | undefined): number | null {
  if (!texto) return null
  // Fechas y años no son cantidades ("esperando marzo 2025" cotizó 2.025 alfajores)
  const t = texto
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|año|del?)\s+(?:de\s+)?20\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/\b20[2-3]\d\b(?!\s*(?:u\b|unid|alfaj|paq|caj))/g, ' ')
    .trim()
  const m = /(\d{1,3}(?:[.\s]\d{3})+|\d+(?:[.,]\d+)?)\s*(k\b|mil\b)?/.exec(t)
  if (!m) return null
  let n: number
  const crudo = m[1]!
  if (/^\d{1,3}(?:[.\s]\d{3})+$/.test(crudo)) n = Number(crudo.replace(/[.\s]/g, ''))
  else n = Number(crudo.replace(',', '.'))
  if (m[2]) n *= 1000
  if (!Number.isFinite(n)) return null
  n = Math.round(n)
  return n > 0 ? n : null
}

/**
 * Gramajes de la línea del [RESUMEN]: "60", "60 g", "60 y 70", "60, 70 g",
 * "60g / 70g". Sin repetidos y en el orden en que los pidió. Ignora números
 * que no pueden ser un gramaje (cantidades, porcentajes).
 */
export function parsearGramajes(texto: string | null | undefined): number[] {
  if (!texto) return []
  const salida: number[] = []
  for (const m of texto.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const n = Math.round(Number(m[0].replace(',', '.')))
    if (n >= 10 && n <= 300 && !salida.includes(n)) salida.push(n)
  }
  return salida
}

/** "cristal" / "personalizado" a partir de lo que escribió el bot; null si no se entiende. */
export function parsearPackaging(texto: string | null | undefined): PackagingCotizacion | null {
  if (!texto) return null
  const t = texto.toLowerCase()
  if (/personaliz|impres|con (?:su|la|mi|tu) marca|bobina|propi[oa]|dise[ñn]o/.test(t)) return 'personalizado'
  if (/cristal|transparente|flow ?pack|neutro|sin impres|liso|gen[eé]rico|est[aá]ndar|sin marca/.test(t)) return 'cristal'
  return null
}

/**
 * Lee del [RESUMEN] los datos para cotizar. Sin cantidad no se cotiza (nunca
 * se inventa). Sin gramaje se usa el default; con un gramaje que no existe en
 * el cotizador tampoco se cotiza. Sin packaging se asume cristal y se avisa.
 *
 * Si el bot no dejó cantidad / packaging, se toman del formulario del landing
 * (ficha del lead) cuando están. Un rango ("300 a 1.000 u./mes") cotiza el
 * número más chico; "Más de 30.000" cotiza 30.000.
 */
export function extraerDatosCotizacion(
  resumen: string | null | undefined,
  opts: { gramajesDisponibles: readonly number[]; gramajeDefault?: number; formulario?: DatosFormularioLead | null },
): ResultadoExtraccion {
  if (!resumen?.trim()) return { ok: false, motivo: 'el bot no dejó resumen' }
  const gramajeDefault = opts.gramajeDefault ?? GRAMAJE_DEFAULT_BOT
  const supuestos: string[] = []
  const formulario = opts.formulario ?? null

  let cantidad = parsearCantidad(leerLinea(resumen, RE_CANTIDAD))
  if (cantidad === null && formulario?.cantidad) {
    cantidad = parsearCantidad(formulario.cantidad)
    if (cantidad !== null) {
      supuestos.push(`cantidad tomada del formulario ("${formulario.cantidad}"): se cotizó ${cantidad.toLocaleString('es-AR')}`)
    }
  }
  if (cantidad === null) return { ok: false, motivo: 'el bot no relevó la cantidad de alfajores' }

  const gramajeTexto = leerLinea(resumen, RE_GRAMAJE)
  const pedidos = gramajeTexto === null ? [] : parsearGramajes(gramajeTexto)
  let elegidos: number[]
  if (gramajeTexto === null) {
    elegidos = [gramajeDefault]
    supuestos.push(`gramaje no indicado: se cotizó ${gramajeDefault} g`)
  } else if (pedidos.length === 0) {
    elegidos = [gramajeDefault]
    supuestos.push(`gramaje "${gramajeTexto}" no se entendió: se cotizó ${gramajeDefault} g`)
  } else {
    elegidos = pedidos
  }
  const hayLista = opts.gramajesDisponibles.length > 0
  if (hayLista) {
    const sinReceta = elegidos.filter((g) => !opts.gramajesDisponibles.includes(g))
    elegidos = elegidos.filter((g) => opts.gramajesDisponibles.includes(g))
    if (elegidos.length === 0) {
      return { ok: false, motivo: `no hay receta del cotizador para ${sinReceta.map((g) => `${g} g`).join(' ni ')}` }
    }
    if (sinReceta.length > 0) {
      supuestos.push(`no hay receta del cotizador para ${sinReceta.map((g) => `${g} g`).join(' ni ')}: no se cotizó`)
    }
  }
  if (elegidos.length > MAX_GRAMAJES_POR_COTIZACION) {
    supuestos.push(`pidió ${elegidos.length} gramajes: se cotizaron los primeros ${MAX_GRAMAJES_POR_COTIZACION}`)
    elegidos = elegidos.slice(0, MAX_GRAMAJES_POR_COTIZACION)
  }
  const [gramaje, ...otrosGramajes] = elegidos as [number, ...number[]]

  const packagingTexto = leerLinea(resumen, RE_PACKAGING)
  let packaging = parsearPackaging(packagingTexto)
  if (packaging === null && formulario?.packaging) {
    packaging = parsearPackaging(formulario.packaging)
    if (packaging !== null) supuestos.push(`packaging tomado del formulario ("${formulario.packaging}"): se cotizó ${packaging}`)
  }
  if (packaging === null) {
    packaging = 'cristal'
    supuestos.push(
      packagingTexto ? `packaging "${packagingTexto}" no se entendió: se cotizó cristal` : 'packaging no indicado: se cotizó cristal',
    )
  }

  return {
    ok: true,
    datos: { cantidad, gramaje, ...(otrosGramajes.length > 0 ? { otrosGramajes } : {}), packaging, supuestos },
  }
}

export function formatNumeroPropuesta(n: number): string {
  return `PROP-${String(n).padStart(5, '0')}`
}

export function formatPesos(n: number): string {
  return `$${n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

/** Texto de la nota interna que queda en el chat al crear la propuesta sola. */
export function armarNotaPropuestaCreada(params: {
  numero: number
  datos: DatosCotizacionBot
  total: number | null
  vigenteHasta: string | null
  /** Si el envío por WhatsApp falló, el motivo; null si salió bien */
  errorEnvio?: string | null
}): string {
  const { numero, datos, total, vigenteHasta, errorEnvio = null } = params
  const detalle =
    `${datos.cantidad.toLocaleString('es-AR')} alfajores de ${datos.gramaje} g, packaging ${datos.packaging}` +
    (total !== null ? `, total ${formatPesos(total)} (IVA incluido)` : '') +
    (vigenteHasta ? `, vigente hasta ${vigenteHasta}` : '')
  const partes = [
    errorEnvio
      ? `Propuesta ${formatNumeroPropuesta(numero)} creada automáticamente por el bot (${detalle}), pero NO se pudo enviar por WhatsApp: ${errorEnvio}. Quedó en borrador: enviala desde la ficha del lead.`
      : `Propuesta ${formatNumeroPropuesta(numero)} creada y enviada por WhatsApp automáticamente por el bot: ${detalle}. El lead pasó a Propuesta enviada.`,
  ]
  if (datos.supuestos.length > 0) partes.push(`Ojo: ${datos.supuestos.join('; ')}.`)
  return partes.join('\n')
}

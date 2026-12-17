/**
 * "Lo vemos en febrero" / "después de las fiestas" / "la próxima temporada":
 * la persona pospone con una fecha. No se le mandan más mensajes automáticos
 * y queda un recordatorio de llamada a mediados de esa fecha (día 15).
 *
 * Reglas puras (sin DB); el efecto en el lead está en postergacion.engine.ts.
 */

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const

/** Prefijo de la nota del recordatorio que pone el sistema al pausar. */
export const NOTA_PAUSA_PREFIJO = 'Pausa automática'

/** Día del mes al que se agenda el recordatorio ("a mediados"). */
const DIA_RECORDATORIO = 15

export type Postergacion = {
  /** YYYY-MM-DD: día del recordatorio */
  fecha: string
  /** Lo que dijo la persona (para la nota) */
  frase: string
}

function normalizar(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function partes(fecha: string): { y: number; m: number } {
  const [y, m] = fecha.split('-').map(Number)
  return { y: y!, m: m! }
}

function dia(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(DIA_RECORDATORIO).padStart(2, '0')}`
}

/** Próximo día 15 del mes `m` (1-12) estrictamente posterior a hoy. */
function proximoMediados(m: number, hoy: string): string {
  const { y } = partes(hoy)
  const esteAnio = dia(y, m)
  return esteAnio > hoy ? esteAnio : dia(y + 1, m)
}

const RE_FIESTAS = /\b(despues de|pasad[oa]s?|cuando pasen|luego de|tras)\s+(las fiestas|fin de ano|ano nuevo|navidad|reyes)\b/
const RE_ANIO_QUE_VIENE = /\b(el ano que viene|el ano proximo|el proximo ano|para el ano que viene)\b/
const RE_TEMPORADA = /\b(proxima temporada|temporada que viene|siguiente temporada|otra temporada|para la temporada)\b/
const RE_VERANO = /\b(despues del verano|pasado el verano|cuando (pase|termine) el verano|terminado el verano)\b/
const RE_MES = new RegExp(
  '\\b(en|para|a partir de|desde|despues de|pasado|recien en|hasta|a principios de|a mediados de|a fines de|a finales de|por)\\s+' +
    `(${MESES.join('|')})\\b`,
)

/**
 * Detecta si el mensaje pospone la charla a una fecha y devuelve el día del
 * recordatorio. `hoy` es el día de Argentina en YYYY-MM-DD.
 *
 * - "después de las fiestas" / "el año que viene" → 15 de enero
 * - "la próxima temporada" / "después del verano" → 15 de marzo
 * - "en febrero", "para marzo", "a partir de abril" → 15 de ese mes
 * - "después de febrero" / "pasado febrero" → 15 del mes siguiente
 * El mes actual no cuenta como postergación ("en diciembre", estando en diciembre).
 */
export function detectarPostergacion(texto: string, hoy: string): Postergacion | null {
  const t = normalizar(texto ?? '')
  if (!t.trim()) return null

  const fiestas = RE_FIESTAS.exec(t) ?? RE_ANIO_QUE_VIENE.exec(t)
  if (fiestas) return { fecha: proximoMediados(1, hoy), frase: fiestas[0] }

  const temporada = RE_TEMPORADA.exec(t) ?? RE_VERANO.exec(t)
  if (temporada) return { fecha: proximoMediados(3, hoy), frase: temporada[0] }

  const mes = RE_MES.exec(t)
  if (mes) {
    const indice = MESES.indexOf(mes[2] as (typeof MESES)[number]) + 1
    const despues = mes[1] === 'despues de' || mes[1] === 'pasado'
    const m = despues ? (indice % 12) + 1 : indice
    if (m === partes(hoy).m) return null
    return { fecha: proximoMediados(m, hoy), frase: mes[0] }
  }
  return null
}

/** Nota del recordatorio que deja el sistema. */
export function notaPausa(frase: string): string {
  return `${NOTA_PAUSA_PREFIJO}: dijo "${frase}". Retomar a mediados de esa fecha.`
}

/**
 * ¿El lead está en pausa por postergación? Es la del sistema (sin autor),
 * con la nota de pausa y la fecha todavía por llegar. Si el vendedor da el
 * recordatorio por cumplido o lo cambia, la pausa se levanta.
 */
export function pausaVigente(
  lead: { recordatorioAt: string | null; recordatorioNota: string | null; recordatorioPor: string | null },
  hoy: string,
): boolean {
  return (
    !!lead.recordatorioAt &&
    lead.recordatorioAt > hoy &&
    lead.recordatorioPor === null &&
    (lead.recordatorioNota ?? '').startsWith(NOTA_PAUSA_PREFIJO)
  )
}

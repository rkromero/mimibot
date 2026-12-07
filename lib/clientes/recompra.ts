/**
 * Recordatorio de recompra: según cada cuánto compra el cliente, al vendedor
 * le aparece una tarea "le toca reponer" unos días antes de la fecha en que
 * le tocaría pedir. Sin ritmo todavía (un solo pedido), cada 15 días.
 *
 * Reglas puras (fechas YYYY-MM-DD, sin DB); el motor está en recompra.engine.ts.
 */

/** Días antes de la próxima compra estimada en que se avisa. */
export const DIAS_ANTES_AVISO = 3
/** Sin ritmo (un pedido) o si no repuso: cada cuántos días se vuelve a avisar. */
export const DIAS_ENTRE_AVISOS = 15
/** Pasado este tiempo sin compras deja de avisar (cliente perdido). */
export const DIAS_MAX_SIN_COMPRA = 180
/** Pedidos con menos días de diferencia cuentan como la misma compra. */
const DIAS_MIN_ENTRE_COMPRAS = 5
/** Título de la tarea: también es la marca para no duplicarla. */
export const TITULO_RECOMPRA = 'Recompra: le toca reponer'

const DIA_MS = 86_400_000

function aMs(fecha: string): number {
  const [y, m, d] = fecha.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!, 12)
}

function aFecha(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aMs(hasta) - aMs(desde)) / DIA_MS)
}

export function sumarDias(fecha: string, dias: number): string {
  return aFecha(aMs(fecha) + dias * DIA_MS)
}

function mediana(nums: number[]): number {
  const o = [...nums].sort((a, b) => a - b)
  const mitad = Math.floor(o.length / 2)
  return o.length % 2 ? o[mitad]! : Math.round((o[mitad - 1]! + o[mitad]!) / 2)
}

/** Días de compra distintos, ordenados, juntando los pedidos de la misma tanda. */
function compras(fechas: ReadonlyArray<string>): string[] {
  const dias = [...new Set(fechas)].sort()
  const out: string[] = []
  for (const d of dias) {
    const ultima = out.at(-1)
    if (ultima && diasEntre(ultima, d) < DIAS_MIN_ENTRE_COMPRAS) out[out.length - 1] = d
    else out.push(d)
  }
  return out
}

/** Cada cuántos días compra (mediana de los intervalos); null con menos de 2 compras. */
export function ritmoDeCompra(fechas: ReadonlyArray<string>): number | null {
  const c = compras(fechas)
  if (c.length < 2) return null
  const intervalos = c.slice(1).map((d, i) => diasEntre(c[i]!, d))
  return mediana(intervalos)
}

export type AvisoRecompra = {
  /** Día del aviso vigente (el último que ya tocó) */
  fechaAviso: string
  ultimaCompra: string
  ritmoDias: number | null
  /** Próxima compra estimada; null si todavía no hay ritmo */
  proximaCompra: string | null
}

/**
 * El aviso que corresponde a hoy, o null si todavía no toca (o el cliente
 * lleva demasiado sin comprar). Primer aviso: 3 días antes de la próxima
 * compra estimada (o a los 15 días si no hay ritmo); si no repone, se repite
 * cada 15 días.
 */
export function avisoRecompraVigente(fechas: ReadonlyArray<string>, hoy: string): AvisoRecompra | null {
  const c = compras(fechas)
  const ultimaCompra = c.at(-1)
  if (!ultimaCompra) return null
  if (diasEntre(ultimaCompra, hoy) > DIAS_MAX_SIN_COMPRA) return null

  const ritmoDias = ritmoDeCompra(fechas)
  const proximaCompra = ritmoDias ? sumarDias(ultimaCompra, ritmoDias) : null
  const primerAviso = ritmoDias
    ? sumarDias(ultimaCompra, Math.max(ritmoDias - DIAS_ANTES_AVISO, 1))
    : sumarDias(ultimaCompra, DIAS_ENTRE_AVISOS)
  if (hoy < primerAviso) return null

  const vueltas = Math.floor(diasEntre(primerAviso, hoy) / DIAS_ENTRE_AVISOS)
  return {
    fechaAviso: sumarDias(primerAviso, vueltas * DIAS_ENTRE_AVISOS),
    ultimaCompra,
    ritmoDias,
    proximaCompra,
  }
}

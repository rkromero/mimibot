/**
 * "Le toca volver a pedir": cada cuánto compra un cliente y desde qué día hay
 * que avisarle al vendedor. Solo helpers puros (sin DB); la consulta está en
 * recompra.service.ts.
 */

/** Pedidos con menos días entre sí que esto son la misma compra (un agregado, una corrección). */
const DIAS_MISMA_COMPRA = 7
/** Con un solo pedido todavía no hay ritmo: se avisa a los 30 días. */
export const DIAS_PRIMERA_RECOMPRA = 30
/** Pasado esto ya no es una reposición, es un cliente que dejó de comprar. */
export const MAX_DIAS_ATRASO = 90
/** Compras recientes que se miran: el ritmo de hace dos años no dice nada del de hoy. */
const MAX_INTERVALOS = 5

export const OPCIONES_POSPONER = [7, 15, 30] as const

export type Recompra = {
  /** Cada cuántos días compra; null si hizo una sola compra */
  cadaDias: number | null
  /** YYYY-MM-DD */
  ultimaCompra: string
  diasDesdeUltima: number
  /** Días pasados desde que le tocaba pedir (0 = hoy) */
  atraso: number
}

/** Fila de GET /api/clientes/recompra. */
export type AvisoRecompra = Recompra & {
  clienteId: string
  nombre: string
  telefono: string | null
  /** Lead de origen, si el usuario puede abrir esa charla */
  leadId: string | null
  sinVendedor: boolean
}

const aDia = (fecha: string) => Date.parse(`${fecha}T00:00:00Z`) / 86_400_000

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b)
  const medio = Math.floor(v.length / 2)
  return Math.round(v.length % 2 ? v[medio]! : (v[medio - 1]! + v[medio]!) / 2)
}

/** `fechas` y `hoy` en YYYY-MM-DD. Devuelve null si todavía no le toca (o si ya pasó demasiado). */
export function calcularRecompra(fechas: string[], hoy: string): Recompra | null {
  const ordenadas = [...new Set(fechas)].sort()
  const ultimaCompra = ordenadas.at(-1)
  if (!ultimaCompra) return null

  const compras: number[] = []
  for (const f of ordenadas) {
    const dia = aDia(f)
    if (compras.length === 0 || dia - compras.at(-1)! >= DIAS_MISMA_COMPRA) compras.push(dia)
  }
  const intervalos = compras.slice(1).map((d, i) => d - compras[i]!).slice(-MAX_INTERVALOS)
  const cadaDias = intervalos.length > 0 ? mediana(intervalos) : null

  const diasDesdeUltima = aDia(hoy) - aDia(ultimaCompra)
  const atraso = diasDesdeUltima - (cadaDias ?? DIAS_PRIMERA_RECOMPRA)
  if (atraso < 0 || atraso > MAX_DIAS_ATRASO) return null
  return { cadaDias, ultimaCompra, diasDesdeUltima, atraso }
}

export function textoRecompra(r: Recompra): string {
  const hace = `hace ${r.diasDesdeUltima} días`
  return r.cadaDias === null
    ? `Hizo un solo pedido, ${hace}`
    : `Compra cada ${r.cadaDias} días y el último pedido fue ${hace}`
}

/** Clave de localStorage: el popup sale una vez por día. */
export const claveRecompraPopupVisto = (userId: string, hoy: string) => `recompra-popup-visto:${userId}:${hoy}`

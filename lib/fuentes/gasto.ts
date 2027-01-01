import { z } from 'zod'

/** Canales pagos: los únicos a los que se les carga gasto. */
export const CANALES_PAGOS = ['Meta Ads', 'Google Ads'] as const
export type CanalPago = (typeof CANALES_PAGOS)[number]
export type GastoMes = { mes: string; canal: string; monto: number }

export const gastoSchema = z.object({
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido'),
  canal: z.enum(CANALES_PAGOS),
  monto: z.number().min(0, 'El gasto no puede ser negativo').max(1e10),
})

const DIA = 86_400_000
const utc = (dia: string) => Date.parse(`${dia}T00:00:00Z`)

/**
 * Gasto de cada canal dentro de [desde, hasta] (YYYY-MM-DD). Se carga por mes:
 * si el período toma parte de un mes, va la parte proporcional a los días. En
 * el mes en curso lo cargado es lo gastado hasta hoy.
 */
export function gastoDelPeriodo(gastos: GastoMes[], desde: string, hasta: string, hoy: string): Record<string, number> {
  const total: Record<string, number> = {}
  for (const g of gastos) {
    const inicio = utc(`${g.mes}-01`)
    const [anio, mes] = g.mes.split('-').map(Number)
    const finDeMes = Date.UTC(anio!, mes!, 1) - DIA
    const fin = g.mes === hoy.slice(0, 7) ? Math.min(finDeMes, utc(hoy)) : finDeMes
    const dias = (fin - inicio) / DIA + 1
    const usados = (Math.min(fin, utc(hasta)) - Math.max(inicio, utc(desde))) / DIA + 1
    if (usados > 0) total[g.canal] = (total[g.canal] ?? 0) + (g.monto * usados) / dias
  }
  return total
}

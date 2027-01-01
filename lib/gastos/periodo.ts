import { parseFechaAR, rangoMesAR, todayStrAR } from '@/lib/dates'

/**
 * Período con el que se filtran los gastos. Viaja en el parámetro `mes` como un
 * solo texto: un mes ('2026-12') o una ventana móvil que termina hoy
 * ('ultimos-30' | 'ultimos-60' | 'ultimos-90').
 */
const DIAS_PERMITIDOS = [30, 60, 90]

export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

function diasDe(periodo: string): number | null {
  const match = /^ultimos-(\d{2})$/.exec(periodo)
  const dias = match ? Number(match[1]) : 0
  return DIAS_PERMITIDOS.includes(dias) ? dias : null
}

export function esMes(periodo: string): boolean {
  return rangoMesAR(periodo) !== null
}

/** Suma (o resta) meses a un 'YYYY-MM'. */
export function sumarMeses(mes: string, cantidad: number): string {
  const [y, m] = mes.split('-').map(Number)
  const d = new Date(Date.UTC(y!, m! - 1 + cantidad, 1))
  return d.toISOString().slice(0, 7)
}

/**
 * Rango [desde, hasta) en horario argentino, o null si el período no es válido.
 * Los "últimos N días" incluyen el día de hoy.
 */
export function rangoPeriodoAR(periodo: string, hoy = todayStrAR()): { desde: Date; hasta: Date } | null {
  const dias = diasDe(periodo)
  if (dias === null) return rangoMesAR(periodo)
  const desde = parseFechaAR(hoy)
  desde.setUTCDate(desde.getUTCDate() - (dias - 1))
  const hasta = parseFechaAR(hoy)
  hasta.setUTCDate(hasta.getUTCDate() + 1)
  return { desde, hasta }
}

/** 'Diciembre 2026' o 'Últimos 30 días'. */
export function etiquetaPeriodo(periodo: string): string {
  const dias = diasDe(periodo)
  if (dias !== null) return `Últimos ${dias} días`
  const [y, m] = periodo.split('-')
  return `${MESES[Number(m) - 1]} ${y}`
}

/** Accesos rápidos, siempre contados desde hoy. */
export function periodosRapidos(hoy = todayStrAR()): Array<{ key: string; label: string }> {
  const mesActual = hoy.slice(0, 7)
  return [
    { key: mesActual, label: 'Este mes' },
    { key: sumarMeses(mesActual, -1), label: 'Mes anterior' },
    ...DIAS_PERMITIDOS.map((d) => ({ key: `ultimos-${d}`, label: `Últimos ${d} días` })),
    { key: sumarMeses(mesActual, -12), label: 'Mismo mes, año anterior' },
  ]
}

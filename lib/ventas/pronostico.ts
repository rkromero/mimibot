/** Cuentas del pronóstico y de los motivos de pérdida, sin base de datos. */

/** Cierres que tienen que haber pasado por una etapa para creerle a su porcentaje. */
export const MINIMO_CIERRES_ETAPA = 20

export type EtapaAbierta = { etapaId: string; etapa: string; leads: number; monto: number }
export type HistoriaEtapa = { etapaId: string; ganados: number; cerrados: number }
export type FilaPronostico = EtapaAbierta & { probabilidad: number; esperado: number; pocosDatos: boolean }

/**
 * Propuestas abiertas por la probabilidad de cerrar desde su etapa: de los
 * leads ya cerrados que pasaron por ahí, cuántos se ganaron. Si pasaron pocos
 * se usa el promedio general, avisando.
 */
export function calcularPronostico(
  abiertas: EtapaAbierta[],
  historia: HistoriaEtapa[],
  general: { ganados: number; cerrados: number },
): FilaPronostico[] {
  const tasa = (h: { ganados: number; cerrados: number }) => (h.cerrados > 0 ? h.ganados / h.cerrados : 0)
  return abiertas.map((a) => {
    const h = historia.find((x) => x.etapaId === a.etapaId)
    const pocosDatos = !h || h.cerrados < MINIMO_CIERRES_ETAPA
    const probabilidad = tasa(pocosDatos ? general : h)
    return { ...a, probabilidad, esperado: a.monto * probabilidad, pocosDatos }
  })
}

export type DimensionPerdida = 'fuente' | 'arquetipo' | 'grado'
export type FilaPerdida = { motivo: string; fuente: string; arquetipo: string; grado: string; cantidad: number }
export type Cruce = { columnas: string[]; filas: { motivo: string; total: number; celdas: number[] }[] }

/** Motivos en filas y la dimensión elegida en columnas, de más a menos. */
export function cruzarPerdidas(datos: FilaPerdida[], dimension: DimensionPerdida): Cruce {
  const sumar = (clave: (f: FilaPerdida) => string) => {
    const m = new Map<string, number>()
    for (const f of datos) m.set(clave(f), (m.get(clave(f)) ?? 0) + f.cantidad)
    return [...m].sort((a, b) => b[1] - a[1])
  }
  const columnas = sumar((f) => f[dimension]).map(([c]) => c)
  return {
    columnas,
    filas: sumar((f) => f.motivo).map(([motivo, total]) => ({
      motivo,
      total,
      celdas: columnas.map((c) => datos.reduce((s, f) => s + (f.motivo === motivo && f[dimension] === c ? f.cantidad : 0), 0)),
    })),
  }
}

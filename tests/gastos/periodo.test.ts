import { describe, it, expect } from 'vitest'
import { etiquetaPeriodo, periodosRapidos, rangoPeriodoAR, sumarMeses } from '@/lib/gastos/periodo'

describe('período de gastos', () => {
  it('los accesos rápidos cruzan bien el cambio de año', () => {
    expect(periodosRapidos('2027-01-01').map((p) => p.key)).toEqual([
      '2027-01', '2026-12', 'ultimos-30', 'ultimos-60', 'ultimos-90', '2026-01',
    ])
  })

  it('últimos 30 días incluye hoy y suma exactamente 30 días en horario AR', () => {
    const r = rangoPeriodoAR('ultimos-30', '2027-01-01')!
    expect(r.desde.toISOString()).toBe('2026-12-03T03:00:00.000Z')
    expect(r.hasta.toISOString()).toBe('2027-01-02T03:00:00.000Z')
  })

  it('un mes sigue dando el rango del mes; lo inválido da null', () => {
    expect(rangoPeriodoAR('2026-12')!.hasta.toISOString()).toBe('2027-01-01T03:00:00.000Z')
    for (const malo of ['ultimos-45', 'ultimos-', '2026-13', 'x']) expect(rangoPeriodoAR(malo)).toBeNull()
  })

  it('suma meses y arma etiquetas', () => {
    expect(sumarMeses('2026-12', 1)).toBe('2027-01')
    expect(sumarMeses('2027-01', -1)).toBe('2026-12')
    expect(etiquetaPeriodo('2026-09')).toBe('Septiembre 2026')
    expect(etiquetaPeriodo('ultimos-90')).toBe('Últimos 90 días')
  })
})

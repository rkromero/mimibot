import { describe, it, expect } from 'vitest'
import { calcularPronostico, cruzarPerdidas } from '@/lib/ventas/pronostico'
import { gastoDelPeriodo } from '@/lib/fuentes/gasto'
import { montoCorto } from '@/lib/leads/monto-corto'

describe('pronóstico', () => {
  const abiertas = [
    { etapaId: 'p', etapa: 'Propuesta', leads: 2, monto: 1000 },
    { etapaId: 'm', etapa: 'Muestra enviada', leads: 1, monto: 500 },
  ]
  it('usa el porcentaje de la etapa si hay historia y el general si no alcanza', () => {
    const r = calcularPronostico(abiertas, [{ etapaId: 'p', ganados: 10, cerrados: 40 }, { etapaId: 'm', ganados: 3, cerrados: 4 }], { ganados: 30, cerrados: 100 })
    expect(r[0]).toMatchObject({ probabilidad: 0.25, esperado: 250, pocosDatos: false })
    expect(r[1]).toMatchObject({ probabilidad: 0.3, esperado: 150, pocosDatos: true })
  })
  it('sin ningún cierre no promete nada', () => {
    expect(calcularPronostico(abiertas, [], { ganados: 0, cerrados: 0 })[0]!.esperado).toBe(0)
  })
})

describe('motivos de pérdida', () => {
  it('cruza motivos con la dimensión elegida, de más a menos', () => {
    const base = { arquetipo: 'x', grado: 'Grado A' }
    const r = cruzarPerdidas([
      { ...base, motivo: 'Precio', fuente: 'Meta Ads', cantidad: 2 },
      { ...base, motivo: 'Otro', fuente: 'Google Ads', cantidad: 1 },
      { ...base, motivo: 'Precio', fuente: 'Google Ads', cantidad: 3 },
    ], 'fuente')
    expect(r.columnas).toEqual(['Google Ads', 'Meta Ads'])
    expect(r.filas[0]).toEqual({ motivo: 'Precio', total: 5, celdas: [3, 2] })
  })
})

describe('gasto en publicidad', () => {
  const gastos = [{ mes: '2026-12', canal: 'Meta Ads', monto: 310 }, { mes: '2027-01', canal: 'Meta Ads', monto: 100 }]
  it('reparte por día y en el mes en curso cuenta hasta hoy', () => {
    expect(gastoDelPeriodo(gastos, '2026-12-22', '2026-12-31', '2027-01-10')['Meta Ads']).toBeCloseTo(100)
    expect(gastoDelPeriodo(gastos, '2026-12-22', '2027-01-31', '2027-01-10')['Meta Ads']).toBeCloseTo(200)
  })
  it('fuera del período no aparece', () => {
    expect(gastoDelPeriodo(gastos, '2026-10-01', '2026-10-31', '2027-01-10')).toEqual({})
  })
})

it('montos cortos', () => {
  expect([850_000, 4_830_000, 131_200_000].map(montoCorto)).toEqual(['$ 850 mil', '$ 4,8 M', '$ 131 M'])
})

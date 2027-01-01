import { describe, it, expect } from 'vitest'
import { calcularRecompra, textoRecompra } from '@/lib/clientes/recompra'

describe('calcularRecompra', () => {
  const mensuales = ['2026-09-01', '2026-10-01', '2026-10-31'] // cada 30 días

  it('avisa desde el día en que le toca, no antes', () => {
    expect(calcularRecompra(mensuales, '2026-11-29')).toBeNull()
    expect(calcularRecompra(mensuales, '2026-11-30')).toMatchObject({ cadaDias: 30, atraso: 0 })
    expect(calcularRecompra(mensuales, '2026-12-05')).toMatchObject({ diasDesdeUltima: 35, atraso: 5 })
  })

  it('un pedido nuevo reinicia la cuenta', () => {
    expect(calcularRecompra([...mensuales, '2026-12-04'], '2026-12-05')).toBeNull()
  })

  it('dos pedidos de la misma semana son una sola compra', () => {
    expect(calcularRecompra(['2026-10-01', '2026-10-03', '2026-10-31'], '2026-12-01')?.cadaDias).toBe(30)
  })

  it('una compra suelta muy espaciada no cambia el ritmo', () => {
    const fechas = ['2026-01-01', '2026-06-30', '2026-07-30', '2026-08-29', '2026-09-28']
    expect(calcularRecompra(fechas, '2026-10-28')?.cadaDias).toBe(30)
  })

  it('con un solo pedido avisa a los 30 días y lo dice', () => {
    expect(calcularRecompra(['2026-11-01'], '2026-11-30')).toBeNull()
    const r = calcularRecompra(['2026-11-01'], '2026-12-01')!
    expect(r.cadaDias).toBeNull()
    expect(textoRecompra(r)).toBe('Hizo un solo pedido, hace 30 días')
  })

  it('no avisa sin pedidos ni por quien dejó de comprar hace mucho', () => {
    expect(calcularRecompra([], '2026-12-01')).toBeNull()
    expect(calcularRecompra(mensuales, '2027-06-01')).toBeNull()
  })
})

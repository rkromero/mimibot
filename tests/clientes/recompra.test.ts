import { describe, expect, it } from 'vitest'
import { avisoRecompraVigente, ritmoDeCompra } from '@/lib/clientes/recompra'
import { notaRecompra } from '@/lib/clientes/recompra.engine'

describe('ritmoDeCompra', () => {
  it('mediana de días entre compras', () => {
    expect(ritmoDeCompra(['2026-09-01', '2026-10-01', '2026-10-31', '2026-12-05'])).toBe(30)
  })
  it('pedidos de la misma semana cuentan como una compra', () => {
    expect(ritmoDeCompra(['2026-10-01', '2026-10-03', '2026-11-01'])).toBe(29)
  })
  it('con una sola compra no hay ritmo', () => {
    expect(ritmoDeCompra(['2026-11-01'])).toBeNull()
    expect(ritmoDeCompra(['2026-11-01', '2026-11-02'])).toBeNull()
  })
})

describe('avisoRecompraVigente', () => {
  const cada30 = ['2026-09-01', '2026-10-01', '2026-10-31']

  it('avisa 3 días antes de la próxima compra estimada', () => {
    expect(avisoRecompraVigente(cada30, '2026-11-26')).toBeNull()
    expect(avisoRecompraVigente(cada30, '2026-11-27')).toEqual({
      fechaAviso: '2026-11-27',
      ultimaCompra: '2026-10-31',
      ritmoDias: 30,
      proximaCompra: '2026-11-30',
    })
  })

  it('si no repone, vuelve a avisar cada 15 días', () => {
    expect(avisoRecompraVigente(cada30, '2026-12-11')?.fechaAviso).toBe('2026-11-27')
    expect(avisoRecompraVigente(cada30, '2026-12-12')?.fechaAviso).toBe('2026-12-12')
  })

  it('sin ritmo: cada 15 días desde la compra', () => {
    expect(avisoRecompraVigente(['2026-11-20'], '2026-12-04')).toBeNull()
    expect(avisoRecompraVigente(['2026-11-20'], '2026-12-05')?.fechaAviso).toBe('2026-12-05')
    expect(avisoRecompraVigente(['2026-11-20'], '2026-12-22')?.fechaAviso).toBe('2026-12-20')
  })

  it('deja de avisar después de 180 días sin compras', () => {
    expect(avisoRecompraVigente(['2026-01-01'], '2026-07-15')).toBeNull()
    expect(avisoRecompraVigente([], '2026-07-15')).toBeNull()
  })

  it('la nota explica el ritmo', () => {
    const aviso = avisoRecompraVigente(cada30, '2026-11-27')!
    expect(notaRecompra(aviso)).toContain('Suele comprar cada 30 días')
    expect(notaRecompra(avisoRecompraVigente(['2026-11-20'], '2026-12-05')!)).toContain('cada 15 días')
  })
})

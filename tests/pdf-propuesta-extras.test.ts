import { describe, expect, it } from 'vitest'
import { calcularPrecioReventa, tiemposPropuesta } from '@/lib/pdf/propuesta-extras'

describe('calcularPrecioReventa', () => {
  it('costo con IVA, +20% al comercio y +30/50% al público, redondeado a la decena', () => {
    expect(calcularPrecioReventa(690)).toEqual({
      costoConIva: 835,
      alComercio: 1010,
      alPublicoMin: 1310,
      alPublicoMax: 1510,
    })
  })

  it('sin precio válido no hay bloque', () => {
    expect(calcularPrecioReventa(0)).toBeNull()
    expect(calcularPrecioReventa(Number.NaN)).toBeNull()
  })
})

describe('tiemposPropuesta', () => {
  it('cristal: RNPA y producción', () => {
    expect(tiemposPropuesta('cristal').map((t) => t.plazo)).toEqual(['aprox. 30 días', '72 hs hábiles'])
  })

  it('personalizado suma la bobina de 30 a 40 días', () => {
    expect(tiemposPropuesta('personalizado').map((t) => t.plazo)).toEqual(['aprox. 30 días', '30 a 40 días', '72 hs hábiles'])
  })
})

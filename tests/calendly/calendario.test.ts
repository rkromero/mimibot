import { describe, expect, it } from 'vitest'
import { diasDelMes, mesVecino } from '@/components/admin/reuniones/Calendario'

describe('calendario de reuniones', () => {
  it('arma semanas completas de lunes a domingo', () => {
    const enero = diasDelMes('2027-01') // empieza viernes, termina domingo
    expect([enero[0], enero.at(-1), enero.length]).toEqual(['2026-12-28', '2027-01-31', 35])
    const febrero = diasDelMes('2027-02') // 28 días justos desde un lunes
    expect([febrero[0], febrero.at(-1), febrero.length]).toEqual(['2027-02-01', '2027-02-28', 28])
  })
  it('cambia de año al pasar de mes', () => {
    expect(mesVecino('2026-12', 1)).toBe('2027-01')
    expect(mesVecino('2027-01', -1)).toBe('2026-12')
  })
})

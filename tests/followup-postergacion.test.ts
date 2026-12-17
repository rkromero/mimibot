import { describe, expect, it } from 'vitest'
import { detectarPostergacion, notaPausa, pausaVigente, NOTA_PAUSA_PREFIJO } from '@/lib/followup/postergacion'

const HOY = '2026-12-07'

describe('detectarPostergacion', () => {
  it('meses con intención: día 15 de ese mes, el año que corresponde', () => {
    expect(detectarPostergacion('Lo vemos en febrero', HOY)?.fecha).toBe('2027-02-15')
    expect(detectarPostergacion('para marzo seguro arranco', HOY)?.fecha).toBe('2027-03-15')
    expect(detectarPostergacion('A partir de Abril', HOY)?.fecha).toBe('2027-04-15')
    expect(detectarPostergacion('recién en enero', HOY)?.fecha).toBe('2027-01-15')
  })

  it('"después de febrero" va al mes siguiente', () => {
    expect(detectarPostergacion('después de febrero te aviso', HOY)?.fecha).toBe('2027-03-15')
    expect(detectarPostergacion('pasado diciembre', '2026-10-01')?.fecha).toBe('2027-01-15')
  })

  it('fiestas y año que viene: 15 de enero', () => {
    expect(detectarPostergacion('Después de las fiestas lo vemos', HOY)?.fecha).toBe('2027-01-15')
    expect(detectarPostergacion('pasadas las fiestas', HOY)?.fecha).toBe('2027-01-15')
    expect(detectarPostergacion('el año que viene', HOY)?.fecha).toBe('2027-01-15')
  })

  it('próxima temporada y después del verano: 15 de marzo', () => {
    expect(detectarPostergacion('para la próxima temporada', HOY)?.fecha).toBe('2027-03-15')
    expect(detectarPostergacion('después del verano', HOY)?.fecha).toBe('2027-03-15')
    expect(detectarPostergacion('la temporada que viene', '2027-02-01')?.fecha).toBe('2027-03-15')
  })

  it('no detecta el mes actual ni mensajes sin fecha', () => {
    expect(detectarPostergacion('en diciembre lo necesito', HOY)).toBeNull()
    expect(detectarPostergacion('mándame la propuesta', HOY)).toBeNull()
    expect(detectarPostergacion('cuánto rinde la bobina?', HOY)).toBeNull()
    expect(detectarPostergacion('', HOY)).toBeNull()
  })

  it('devuelve la frase para la nota', () => {
    expect(detectarPostergacion('Lo vemos en febrero', HOY)?.frase).toBe('en febrero')
  })
})

describe('pausaVigente', () => {
  const pausa = { recordatorioAt: '2027-02-15', recordatorioNota: notaPausa('en febrero'), recordatorioPor: null }

  it('vale mientras la fecha no llega y la puso el sistema', () => {
    expect(notaPausa('x').startsWith(NOTA_PAUSA_PREFIJO)).toBe(true)
    expect(pausaVigente(pausa, HOY)).toBe(true)
  })

  it('se levanta al llegar la fecha o si el vendedor lo cambió', () => {
    expect(pausaVigente(pausa, '2027-02-15')).toBe(false)
    expect(pausaVigente({ ...pausa, recordatorioPor: 'user-1' }, HOY)).toBe(false)
    expect(pausaVigente({ ...pausa, recordatorioNota: 'llamar' }, HOY)).toBe(false)
    expect(pausaVigente({ recordatorioAt: null, recordatorioNota: null, recordatorioPor: null }, HOY)).toBe(false)
  })
})

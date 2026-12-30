import { describe, expect, it } from 'vitest'
import { tagCamino } from '@/lib/leads/camino'

describe('camino del lead (prueba "bot o reunión")', () => {
  it('etiqueta solo a los que entraron en el sorteo', () => {
    expect(tagCamino({ sorteo: 'Sí', camino: 'reunion' })).toBe('prueba-reunion')
    expect(tagCamino({ sorteo: 'Sí', camino: 'bot' })).toBe('prueba-bot')
    expect(tagCamino({ sorteo: 'No', camino: 'bot' })).toBeNull()
    expect(tagCamino({})).toBeNull()
  })
})

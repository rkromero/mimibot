import { describe, it, expect } from 'vitest'
import { armarCharla, faltaCompletar, leerResumen, limpiarRespuesta } from '@/lib/claude/asistente-reglas'

const msg = (senderType: string, body: string | null, contentType = 'text') =>
  ({ senderType, body, contentType, sentAt: '2026-12-30T15:00:00Z' })

describe('ayuda con IA', () => {
  it('las notas internas entran en el resumen pero nunca en la respuesta al cliente', () => {
    const charla = [msg('contact', 'Hola'), msg('agent', 'Ojo que regatea', 'internal_note')]
    expect(armarCharla(charla, true)).toContain('NOTA INTERNA: Ojo que regatea')
    expect(armarCharla(charla, false)).not.toContain('regatea')
  })

  it('marca los adjuntos sin texto', () => {
    expect(armarCharla([msg('contact', null, 'audio')], false)).toContain('CLIENTE: [audio]')
  })

  it('lee el resumen aunque venga con negritas', () => {
    expect(leerResumen('**Qué busca:** 300 alfajores\nCómo viene: recibió la propuesta\nQué falta: que confirme')).toEqual([
      { titulo: 'Qué busca', texto: '300 alfajores' },
      { titulo: 'Cómo viene', texto: 'recibió la propuesta' },
      { titulo: 'Qué falta', texto: 'que confirme' },
    ])
    expect(leerResumen('No sé')).toBeNull()
  })

  it('saca marcadores del bot, deja los huecos y los detecta', () => {
    expect(limpiarRespuesta('"Dale, te lo confirmo. [HANDOFF]"')).toBe('Dale, te lo confirmo.')
    const conHueco = limpiarRespuesta('Te llega el [completar: fecha de entrega].')
    expect(conHueco).toContain('[completar: fecha de entrega]')
    expect(faltaCompletar(conHueco)).toBe(true)
  })
})

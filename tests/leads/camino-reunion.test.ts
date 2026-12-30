/**
 * Prueba "bot o reunión": reglas del camino (lib/leads/camino.ts) y webhook de
 * Calendly (firma y respuestas de la ruta).
 */
import { createHmac } from 'crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockProcesar } = vi.hoisted(() => ({ mockProcesar: vi.fn() }))
vi.mock('@/db', () => ({ db: {} }))
vi.mock('@/lib/leads/reunion', async (original) => ({
  ...(await original<typeof import('@/lib/leads/reunion')>()),
  procesarEventoCalendly: mockProcesar,
}))

import { POST } from '@/app/api/webhooks/calendly/route'
import { firmaCalendlyValida } from '@/lib/calendly/firma'
import { tagCamino } from '@/lib/leads/camino'

const CLAVE = 'clave-de-prueba'
const firmar = (cuerpo: string, t = Math.floor(Date.now() / 1000), clave = CLAVE) =>
  `t=${t},v1=${createHmac('sha256', clave).update(`${t}.${cuerpo}`).digest('hex')}`

describe('camino del lead', () => {
  it('etiqueta solo a los que entraron en el sorteo', () => {
    expect(tagCamino({ sorteo: 'Sí', camino: 'reunion' })).toBe('prueba-reunion')
    expect(tagCamino({ sorteo: 'Sí', camino: 'bot' })).toBe('prueba-bot')
    expect(tagCamino({ sorteo: 'No', camino: 'bot' })).toBeNull()
    expect(tagCamino({})).toBeNull()
  })
})

describe('firma de Calendly', () => {
  it('acepta la correcta y rechaza clave, cuerpo o fecha que no coinciden', () => {
    const t = Math.floor(Date.now() / 1000)
    expect(firmaCalendlyValida('{}', firmar('{}'), CLAVE)).toBe(true)
    expect(firmaCalendlyValida('{ }', firmar('{}'), CLAVE)).toBe(false)
    expect(firmaCalendlyValida('{}', firmar('{}', t, 'otra'), CLAVE)).toBe(false)
    expect(firmaCalendlyValida('{}', firmar('{}', t - 600), CLAVE)).toBe(false)
    expect(firmaCalendlyValida('{}', null, CLAVE)).toBe(false)
    expect(firmaCalendlyValida('{}', `t=${t},v1=zz`, CLAVE)).toBe(false)
  })
})

describe('POST /api/webhooks/calendly', () => {
  const evento = JSON.stringify({
    event: 'invitee.created',
    payload: { uri: 'https://api.calendly.com/x/1', scheduled_event: { start_time: '2027-01-05T13:00:00.000000Z' } },
  })
  const pedir = (cuerpo: string, firma: string) =>
    POST(new NextRequest('http://x/api/webhooks/calendly', {
      method: 'POST', body: cuerpo, headers: { 'calendly-webhook-signature': firma },
    }))

  beforeEach(() => {
    vi.stubEnv('CALENDLY_WEBHOOK_SIGNING_KEY', CLAVE)
    mockProcesar.mockReset().mockResolvedValue('registrada')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('procesa el evento firmado', async () => {
    expect((await pedir(evento, firmar(evento))).status).toBe(200)
    expect(mockProcesar).toHaveBeenCalledOnce()
  })

  it('sin clave, firma mala o datos inválidos no procesa nada', async () => {
    expect((await pedir(evento, 't=1,v1=00')).status).toBe(401)
    expect((await pedir('{}', firmar('{}'))).status).toBe(400)
    vi.stubEnv('CALENDLY_WEBHOOK_SIGNING_KEY', '')
    expect((await pedir(evento, firmar(evento))).status).toBe(503)
    expect(mockProcesar).not.toHaveBeenCalled()
  })

  it('devuelve 500 si falla, para que Calendly reintente', async () => {
    mockProcesar.mockRejectedValue(new Error('db'))
    expect((await pedir(evento, firmar(evento))).status).toBe(500)
  })
})

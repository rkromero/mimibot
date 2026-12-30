/**
 * prepararUltimoSeguimiento / enviarUltimoSeguimiento cuando el cliente escribió último:
 *  - sin nada nuestro después → bloquea.
 *  - con una plantilla después → deja mandar y avisa.
 *  - en un envío masivo ese caso se omite, sin mandar nada.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ mensajes: vi.fn(), enviar: vi.fn() }))

vi.mock('@/db', () => {
  const uno = (v: unknown) => ({ findFirst: vi.fn().mockResolvedValue(v), findMany: vi.fn().mockResolvedValue([]) })
  return {
    db: {
      query: {
        followUpConfig: uno(undefined),
        leads: uno({ id: 'l1', isOpen: true, contactId: 'c1', productInterest: null, followUpReason: null, followUpStatus: null }),
        conversations: uno({ id: 'conv1', waContactPhone: '5491100000000' }),
        messages: { findMany: m.mensajes },
        whatsappTemplates: uno({ bodyText: 'Hola, ¿seguimos?', variables: [] }),
        contacts: uno({ name: 'Marcelo' }),
      },
    },
  }
})
vi.mock('@/lib/whatsapp/reemplazos', () => ({ plantillaVigente: vi.fn(async (n: string) => n) }))
vi.mock('@/lib/whatsapp/client', () => ({ sendTemplateMessage: m.enviar }))

import { enviarUltimoSeguimiento, prepararUltimoSeguimiento } from '@/lib/followup/engine'

const cliente = { senderType: 'contact', contentType: 'text', direction: 'inbound', body: 'La próxima semana hablamos', sentAt: new Date('2026-12-10T12:00:00Z') }
const plantilla = { senderType: 'bot', contentType: 'template', direction: 'outbound', body: '¿Te llegó bien?', sentAt: new Date('2026-12-12T12:00:00Z') }

beforeEach(() => m.enviar.mockReset())

describe('último seguimiento con el cliente sin contestar', () => {
  it('sin nada nuestro después: bloquea', async () => {
    m.mensajes.mockResolvedValue([cliente])
    const r = await prepararUltimoSeguimiento('l1', 'Teo')
    expect(r).toMatchObject({ ok: false, motivo: expect.stringContaining('todavía no le respondimos') as string })
  })

  it('con una plantilla después: se puede mandar, con aviso', async () => {
    m.mensajes.mockResolvedValue([plantilla, cliente])
    const r = await prepararUltimoSeguimiento('l1', 'Teo')
    expect(r).toMatchObject({ ok: true, aviso: expect.stringContaining('La próxima semana hablamos') as string })
  })

  it('en un envío masivo se omite y no sale nada', async () => {
    m.mensajes.mockResolvedValue([plantilla, cliente])
    await expect(enviarUltimoSeguimiento('l1', { id: 'u1', name: 'Teo' }, { envioMasivoId: 'e1' })).rejects.toThrow('solo le salió una plantilla')
    expect(m.enviar).not.toHaveBeenCalled()
  })
})

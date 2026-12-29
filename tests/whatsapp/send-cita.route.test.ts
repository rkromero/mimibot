/** POST /api/whatsapp/send citando un mensaje (replyToMessageId). */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({
  findMessage: vi.fn(),
  sendText: vi.fn(),
  sendMedia: vi.fn(),
  insertValues: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: () => Promise.resolve({ user: { id: 'u-1', role: 'agent', name: 'Toti' } }) }))
vi.mock('@/lib/whatsapp/apertura', () => ({
  resolverConversacionParaEnvio: () => Promise.resolve({ waContactPhone: '5492966412541', contactName: 'G', productoInteres: null }),
  variablesParaChat: vi.fn(),
}))
vi.mock('@/lib/whatsapp/ventana', () => ({ estaDentroDe24h: () => Promise.resolve(true) }))
vi.mock('@/lib/followup/engine', () => ({ esPlantillaUltimoSeguimiento: vi.fn(), enviarUltimoSeguimiento: vi.fn() }))
vi.mock('@/lib/whatsapp/imagen-meta', () => ({ adaptarImagenParaMeta: (x: unknown) => Promise.resolve(x) }))
vi.mock('@/lib/whatsapp/media', () => ({ persistOutboundMedia: () => Promise.resolve('k') }))
vi.mock('@/lib/whatsapp/client', () => ({
  sendTextMessage: m.sendText,
  sendMediaMessage: m.sendMedia,
  uploadMediaToMeta: () => Promise.resolve('media-1'),
  sendTemplateMessage: vi.fn(),
  buildBodyComponents: vi.fn(),
}))
vi.mock('@/db', () => ({
  db: {
    query: { messages: { findFirst: m.findMessage } },
    insert: () => ({
      values: (v: object) => {
        m.insertValues(v)
        return { returning: () => Promise.resolve([{ id: 'msg-1', ...v }]) }
      },
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    execute: () => Promise.resolve(),
  },
}))

import { POST } from '@/app/api/whatsapp/send/route'

const CONV = 'cccccccc-0000-4000-8000-000000000001'
const MSG = 'aaaaaaaa-0000-4000-8000-000000000001'
const URL = 'http://localhost/api/whatsapp/send'
const texto = (extra: object) =>
  POST(new NextRequest(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversationId: CONV, body: 'Dale', ...extra }) }))

beforeEach(() => {
  vi.clearAllMocks()
  m.findMessage.mockResolvedValue({ waMessageId: 'wamid.citado' })
  m.sendText.mockResolvedValue('wamid.nuevo')
  m.sendMedia.mockResolvedValue('wamid.nuevo')
})

describe('POST /api/whatsapp/send con cita', () => {
  it('texto: manda el wamid citado a Meta y lo guarda', async () => {
    expect((await texto({ replyToMessageId: MSG })).status).toBe(201)
    expect(m.sendText).toHaveBeenCalledWith('5492966412541', 'Dale', 'wamid.citado')
    expect(m.insertValues).toHaveBeenCalledWith(expect.objectContaining({ waContextId: 'wamid.citado' }))
  })

  it('sin cita: sale como siempre', async () => {
    expect((await texto({})).status).toBe(201)
    expect(m.sendText).toHaveBeenCalledWith('5492966412541', 'Dale')
    expect(m.findMessage).not.toHaveBeenCalled()
  })

  it.each([
    ['de otra conversación o inexistente', undefined],
    ['que nunca salió por WhatsApp', { waMessageId: null }],
  ])('mensaje %s: 400 y no se manda nada', async (_caso, fila) => {
    m.findMessage.mockResolvedValue(fila)
    expect((await texto({ replyToMessageId: MSG })).status).toBe(400)
    expect(m.insertValues).not.toHaveBeenCalled()
    expect(m.sendText).not.toHaveBeenCalled()
  })

  it('archivo adjunto: también cita', async () => {
    const fd = new FormData()
    fd.append('file', new Blob(['x'], { type: 'application/pdf' }), 'a.pdf')
    fd.append('conversationId', CONV)
    fd.append('replyToMessageId', MSG)
    expect((await POST(new NextRequest(URL, { method: 'POST', body: fd }))).status).toBe(201)
    expect(m.sendMedia).toHaveBeenCalledWith('5492966412541', 'media-1', 'document', undefined, 'wamid.citado')
  })
})

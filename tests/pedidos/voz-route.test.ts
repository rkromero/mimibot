/**
 * POST /api/pedidos/voz e interpretarDictado (con Claude y Whisper mockeados).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockAuth, mockArmar, mockTranscribir, mockHabilitada, mockCreate } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockArmar: vi.fn(),
  mockTranscribir: vi.fn(),
  mockHabilitada: vi.fn(),
  mockCreate: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mockAuth }))
vi.mock('@/db', () => ({ db: {} }))
vi.mock('@/lib/pedidos/voz/service', () => ({ armarBorradorPorVoz: mockArmar }))
vi.mock('@/lib/whatsapp/transcripcion', () => ({
  transcribirAudio: mockTranscribir,
  transcripcionHabilitada: mockHabilitada,
}))
vi.mock('@/lib/claude/client', () => ({ anthropic: { messages: { create: mockCreate } } }))

import { POST } from '@/app/api/pedidos/voz/route'
import { interpretarDictado } from '@/lib/pedidos/voz/interpretar'

const USER = { id: 'u1', role: 'agent' }

function req(campos: Record<string, string | Blob>) {
  const form = new FormData()
  for (const [k, v] of Object.entries(campos)) form.append(k, v)
  return new NextRequest('http://localhost/api/pedidos/voz', { method: 'POST', body: form })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockAuth.mockResolvedValue({ user: USER })
  mockHabilitada.mockReturnValue(true)
  mockArmar.mockResolvedValue({ cliente: null, items: [] })
})

describe('POST /api/pedidos/voz', () => {
  it('401 sin sesión', async () => {
    mockAuth.mockResolvedValueOnce(null)
    expect((await POST(req({ texto: 'hola' }))).status).toBe(401)
  })

  it.each(['gerente', 'vendedor', 'fabrica', 'repartidor'])('403 para %s', async (role) => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'x', role } })
    expect((await POST(req({ texto: '200 alfajores' }))).status).toBe(403)
    expect(mockArmar).not.toHaveBeenCalled()
  })

  it('400 sin audio ni texto', async () => {
    expect((await POST(req({}))).status).toBe(400)
  })

  it('con texto no transcribe', async () => {
    const res = await POST(req({ texto: '200 alfajores al cliente test' }))
    expect(res.status).toBe(200)
    expect(mockTranscribir).not.toHaveBeenCalled()
    expect(mockArmar).toHaveBeenCalledWith({ user: USER, texto: '200 alfajores al cliente test', actual: null })
  })

  it('con audio transcribe y arma', async () => {
    mockTranscribir.mockResolvedValueOnce('20 alfajores negros')
    const res = await POST(req({ audio: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }) }))
    expect(res.status).toBe(200)
    expect(mockTranscribir).toHaveBeenCalledWith(expect.any(Buffer), 'audio/webm')
    const json = await res.json() as { data: { transcripcion: string } }
    expect(json.data.transcripcion).toBe('20 alfajores negros')
  })

  it('502 si la transcripción falla', async () => {
    mockTranscribir.mockResolvedValueOnce(null)
    const res = await POST(req({ audio: new Blob([new Uint8Array([1])], { type: 'audio/webm' }) }))
    expect(res.status).toBe(502)
  })

  it('pasa el borrador validado como corrección', async () => {
    const borrador = {
      cliente: { id: '550e8400-e29b-41d4-a716-446655440000', nombre: 'Test' },
      items: [{ productoId: null, nombre: null, cantidad: 200, precioUnitario: null, textoOriginal: '200 alfajores' }],
      descuento: 0, costoEnvio: 0, observaciones: null,
    }
    await POST(req({ texto: 'son blancos', borrador: JSON.stringify(borrador) }))
    expect(mockArmar).toHaveBeenCalledWith(expect.objectContaining({ actual: expect.objectContaining({ cliente: borrador.cliente }) }))
  })

  it('400 con borrador inválido', async () => {
    expect((await POST(req({ texto: 'x', borrador: '{"cliente":5}' }))).status).toBe(400)
  })
})

describe('interpretarDictado', () => {
  const catalogo = [{ id: 'p1', nombre: 'Alfajor CDA Blanco 70GR', marca: 'CDA', pesoG: 70, unidadVenta: 'unidad', precio: 650 }]
  const salida = {
    cliente_texto: 'test',
    items: [{ texto: '200 blancos', producto_id: 'p1', candidatos_ids: [], cantidad: 200, precio_unitario: null, pregunta: null }],
    descuento_pct: null, costo_envio: null, observaciones: null, dudas: [],
  }

  it('manda catálogo y structured output, y parsea la respuesta', async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(salida) }] })
    const r = await interpretarDictado({ texto: '200 alfajores blanco 70', catalogo, actual: null })
    expect(r.items[0]!.producto_id).toBe('p1')

    const body = mockCreate.mock.calls[0]![0] as { model: string; output_config: { format: { type: string } }; messages: Array<{ content: string }> }
    expect(body.model).toBe('claude-opus-5-5')
    expect(body.output_config.format.type).toBe('json_schema')
    expect(body.messages[0]!.content).toContain('p1 | CDA | Alfajor CDA Blanco 70GR')
    expect(body.messages[0]!.content).toContain('DICTADO:')
  })

  it('con pedido actual lo marca como corrección', async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(salida) }] })
    await interpretarDictado({
      texto: 'que sean 300',
      catalogo,
      actual: { cliente: null, items: [{ productoId: 'p1', nombre: 'x', cantidad: 200, precioUnitario: 650, textoOriginal: '' }], descuento: 0, costoEnvio: 0, observaciones: null },
    })
    const body = mockCreate.mock.calls[0]![0] as { messages: Array<{ content: string }> }
    expect(body.messages[0]!.content).toContain('PEDIDO ACTUAL:')
    expect(body.messages[0]!.content).toContain('CORRECCIÓN DICTADA:')
  })

  it('respuesta que no es JSON → error 502', async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'no sé' }] })
    await expect(interpretarDictado({ texto: 'x', catalogo, actual: null })).rejects.toMatchObject({ statusCode: 502 })
  })

  it('rechazo del modelo → 422', async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: 'refusal', content: [] })
    await expect(interpretarDictado({ texto: 'x', catalogo, actual: null })).rejects.toMatchObject({ statusCode: 422 })
  })
})

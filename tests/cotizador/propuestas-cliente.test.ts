/**
 * Cotizar a alguien que ya es cliente: la propuesta es del cliente (no de un
 * lead), respeta la cartera y no toca el embudo ni el seguimiento de leads.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuthzError } from '@/lib/errors'
import { VentanaCerradaError } from '@/lib/pedidos/enviar-archivo-cliente'

const m = vi.hoisted(() => ({
  auth: vi.fn(), accesoCliente: vi.fn(), accesoLead: vi.fn(),
  crear: vi.fn(), listar: vi.fn(), findPropuesta: vi.fn(),
  set: vi.fn(), insert: vi.fn(),
  waCliente: vi.fn(), waLead: vi.fn(), marcar: vi.fn(), registrarLead: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: m.auth }))
vi.mock('@/lib/authz', () => ({ canAccessLead: m.accesoLead, requireAdmin: vi.fn() }))
vi.mock('@/lib/authz/clientes', () => ({ canAccessCliente: m.accesoCliente }))
vi.mock('@/db', () => ({
  db: {
    query: { propuestas: { findFirst: m.findPropuesta } },
    update: () => ({ set: (v: unknown) => { m.set(v); return { where: () => Promise.resolve() } } }),
    insert: m.insert,
  },
}))
vi.mock('@/lib/cotizador/propuestas.service', () => ({
  crearPropuestaCliente: m.crear, listarPropuestasCliente: m.listar,
}))
vi.mock('@/lib/cotizador/enviar-propuesta.service', () => ({
  enviarPropuestaAClientePorWhatsapp: m.waCliente,
  enviarPropuestaPorWhatsapp: m.waLead,
  marcarPropuestaEnviada: m.marcar,
  registrarEnvioPropuesta: m.registrarLead,
}))
vi.mock('@/lib/pdf/propuesta.service', () => ({
  generarPropuestaPdf: vi.fn().mockResolvedValue({ buffer: Buffer.from('pdf'), filename: 'p.pdf', numero: 60 }),
}))

import { GET, POST } from '@/app/api/clientes/[id]/propuestas/route'
import { POST as ENVIAR } from '@/app/api/propuestas/[id]/enviar/route'
import { DELETE } from '@/app/api/propuestas/[id]/route'

const CLIENTE_ID = '5a1b2c3d-0000-4000-8000-000000000061'
const PROP_ID = '5a1b2c3d-0000-4000-8000-000000000060'
const INPUT = { cantidad: 1000, gramaje: 60, packaging: 'cristal', descuentoManualPct: 0 }
const params = (id: string) => ({ params: Promise.resolve({ id }) })
const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/x', { method, ...(body ? { body: JSON.stringify(body) } : {}) })

beforeEach(() => {
  vi.clearAllMocks()
  m.auth.mockResolvedValue({ user: { id: 'vend-1', role: 'agent' } })
  m.accesoCliente.mockResolvedValue(undefined)
  m.waCliente.mockResolvedValue(undefined)
  m.findPropuesta.mockResolvedValue({
    id: PROP_ID, numero: 60, leadId: null, clienteId: CLIENTE_ID, estado: 'borrador', creadoPor: 'vend-1',
    lead: null, cliente: { nombre: 'Ana', email: null },
  })
})

describe('/api/clientes/[id]/propuestas', () => {
  it('crea la propuesta a nombre del cliente', async () => {
    m.crear.mockResolvedValue({ id: PROP_ID, numero: 60, estado: 'borrador' })
    const res = await POST(req('POST', INPUT), params(CLIENTE_ID))
    expect(res.status).toBe(201)
    expect(m.crear).toHaveBeenCalledWith(CLIENTE_ID, INPUT, 'vend-1')
  })

  it('cliente de otra cartera: 403, ni crea ni lista', async () => {
    m.accesoCliente.mockRejectedValue(new AuthzError('No tenés acceso a este cliente'))
    expect((await POST(req('POST', INPUT), params(CLIENTE_ID))).status).toBe(403)
    expect((await GET(req('GET'), params(CLIENTE_ID))).status).toBe(403)
    expect(m.crear).not.toHaveBeenCalled()
    expect(m.listar).not.toHaveBeenCalled()
  })
})

describe('POST /api/propuestas/[id]/enviar — propuesta de un cliente', () => {
  it('la manda a su WhatsApp y no toca etapa ni seguimiento', async () => {
    const res = await ENVIAR(req('POST', { via: 'whatsapp' }), params(PROP_ID))
    expect(res.status).toBe(200)
    expect(m.waCliente).toHaveBeenCalledWith(CLIENTE_ID, expect.anything(), 'PROP-00060', 'vend-1')
    expect(m.marcar).toHaveBeenCalledWith(PROP_ID)
    expect(m.waLead).not.toHaveBeenCalled()
    expect(m.registrarLead).not.toHaveBeenCalled()
  })

  it('pasadas las 24 hs avisa y no queda como enviada', async () => {
    m.waCliente.mockRejectedValue(new VentanaCerradaError('Pasaron más de 24 hs'))
    const res = await ENVIAR(req('POST', { via: 'whatsapp' }), params(PROP_ID))
    expect(res.status).toBe(422)
    expect(m.marcar).not.toHaveBeenCalled()
  })

  it('sin email cargado: 400 y no queda como enviada', async () => {
    const res = await ENVIAR(req('POST', { via: 'email' }), params(PROP_ID))
    expect(res.status).toBe(400)
    expect(m.marcar).not.toHaveBeenCalled()
  })

  it('sin acceso al cliente: 403 y no manda nada', async () => {
    m.accesoCliente.mockRejectedValue(new AuthzError('No tenés acceso a este cliente'))
    const res = await ENVIAR(req('POST', { via: 'whatsapp' }), params(PROP_ID))
    expect(res.status).toBe(403)
    expect(m.waCliente).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/propuestas/[id] — propuesta de un cliente', () => {
  it('la da de baja sin escribir en el historial de leads', async () => {
    const res = await DELETE(req('DELETE'), params(PROP_ID))
    expect(res.status).toBe(200)
    expect(m.set.mock.calls[0]?.[0]).toMatchObject({ deletedAt: expect.any(Date) as Date })
    expect(m.insert).not.toHaveBeenCalled()
  })
})

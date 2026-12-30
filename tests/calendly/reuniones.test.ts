/** Lectura de reservas (lib/calendly/api.ts) y GET /api/admin/reuniones. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }))
vi.mock('@/lib/auth', () => ({ auth: mockAuth }))
vi.mock('@/lib/leads/reunion', () => ({
  sincronizarReservas: vi.fn().mockResolvedValue(0),
  leadsDeReservas: vi.fn().mockResolvedValue(new Map([['inv/ana', 'lead-1']])),
}))

const evento = (id: string, extra = {}) => ({
  uri: `https://api.calendly.com/scheduled_events/${id}`, status: 'active', updated_at: '1',
  start_time: '2027-01-06T13:00:00.000000Z', end_time: '2027-01-06T13:20:00.000000Z',
  location: { type: 'google_conference', join_url: 'https://meet.google.com/abc' }, ...extra,
})
const invitado = (nombre: string, extra = {}) => ({ uri: `inv/${nombre}`, status: 'active', name: nombre, email: 'X@Y.com', ...extra })

let respuestas: Record<string, unknown>
const mockFetch = vi.fn(async (url: URL) => {
  const clave = url.pathname + (url.searchParams.get('page_token') ?? '')
  return clave in respuestas ? Response.json(respuestas[clave]) : new Response('{}', { status: 401 })
})

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('CALENDLY_API_TOKEN', 'clave')
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockClear()
  mockAuth.mockResolvedValue({ user: { id: 'u', role: 'admin' } })
  respuestas = {
    '/users/me': { resource: { uri: 'https://api.calendly.com/users/yo' } },
    '/scheduled_events': { collection: [evento('1')], pagination: { next_page_token: 'p2' } },
    '/scheduled_eventsp2': {
      collection: [evento('2', { status: 'canceled', location: { join_url: 'javascript:alert(1)' } })],
      pagination: { next_page_token: null },
    },
    '/scheduled_events/1/invitees': { collection: [invitado('ana', { old_invitee: 'inv/vieja' })] },
    '/scheduled_events/2/invitees': {
      collection: [
        invitado('beto', { status: 'canceled', cancellation: { reason: ' No puedo ', canceler_type: 'invitee' } }),
        invitado('caro', { status: 'canceled', rescheduled: true }),
      ],
    },
  }
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('listarReservas', () => {
  it('junta las páginas y distingue activas, canceladas y cambiadas de horario', async () => {
    const { listarReservas } = await import('@/lib/calendly/api')
    const r = await listarReservas(new Date(0), new Date(1))
    expect(r.map((x) => [x.nombre, x.estado])).toEqual([['ana', 'activa'], ['beto', 'cancelada'], ['caro', 'reprogramada']])
    expect(r[0]).toMatchObject({ meet: 'https://meet.google.com/abc', email: 'x@y.com', anteriorUri: 'inv/vieja' })
    expect(r[1]).toMatchObject({ meet: null, motivo: 'No puedo', canceloElEquipo: false })
  })

  it('no vuelve a pedir los invitados de un evento que no cambió', async () => {
    const { listarReservas } = await import('@/lib/calendly/api')
    await listarReservas(new Date(0), new Date(1))
    mockFetch.mockClear()
    respuestas['/scheduled_events'] = { collection: [evento('1', { updated_at: '2' })], pagination: { next_page_token: 'p2' } }
    await listarReservas(new Date(0), new Date(1))
    expect(mockFetch.mock.calls.map(([u]) => u.pathname)).toEqual([
      '/scheduled_events', '/scheduled_events', '/scheduled_events/1/invitees',
    ])
  })
})

describe('GET /api/admin/reuniones', () => {
  const pedir = async () => (await import('@/app/api/admin/reuniones/route')).GET()

  it('devuelve las reservas con el lead de cada una', async () => {
    const { data } = await (await pedir()).json()
    expect(data.conectado).toBe(true)
    expect(data.reuniones.map((r: { leadId: string | null }) => r.leadId)).toEqual(['lead-1', null, null])
  })

  it('sin clave avisa que falta conectar y no llama a Calendly', async () => {
    vi.stubEnv('CALENDLY_API_TOKEN', '')
    expect((await (await pedir()).json()).data).toEqual({ conectado: false, reuniones: [] })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('si Calendly rechaza la clave lo dice', async () => {
    respuestas = {}
    const res = await pedir()
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/rechazó la clave/)
  })

  it('solo admin', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'gerente' } })
    expect((await pedir()).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

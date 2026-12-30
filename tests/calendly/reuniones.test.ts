/** Lectura de reservas (lib/calendly/api.ts) y GET /api/admin/reuniones. */
import { NextRequest } from 'next/server'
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
const mockFetch = vi.fn(async (url: URL, _init?: RequestInit) => {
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

  it('un permiso que falta no se confunde con una clave rechazada', async () => {
    mockFetch.mockResolvedValueOnce(new Response('{}', { status: 403 }))
    expect((await (await pedir()).json()).error).toMatch(/no tiene permiso/)
  })

  it('solo admin', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'gerente' } })
    expect((await pedir()).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('GET /api/admin/reuniones/hoy', () => {
  const pedir = async () => (await import('@/app/api/admin/reuniones/hoy/route')).GET()
  afterEach(() => { vi.useRealTimers() })

  it('cuenta solo las activas del día argentino', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-07T01:30:00Z') }) // 6 de enero, 22:30 en Argentina
    expect(await (await pedir()).json()).toEqual({ data: { total: 1 } })
    const url = mockFetch.mock.calls.map(([u]) => u).find((u) => u.pathname === '/scheduled_events')!
    expect([url.searchParams.get('min_start_time'), url.searchParams.get('max_start_time')])
      .toEqual(['2027-01-06T03:00:00.000Z', '2027-01-07T03:00:00.000Z'])
  })

  it('solo admin', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'gerente' } })
    expect((await pedir()).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('crear y cancelar', () => {
  const post = (cuerpo: unknown) => new NextRequest('http://x', { method: 'POST', body: JSON.stringify(cuerpo) })
  const nueva = {
    inicio: '2027-01-06T13:00:00.000Z', nombre: 'Ana', email: 'ana@ejemplo.com',
    respuestas: [{ pregunta: 'WhatsApp', respuesta: '11', posicion: 1 }],
  }
  const enviado = () => {
    const [url, init] = mockFetch.mock.calls.find(([, i]) => i?.method === 'POST')!
    return { ruta: url.pathname, cuerpo: JSON.parse(init!.body as string) }
  }
  beforeEach(() => {
    respuestas['/event_types'] = { collection: [
      { uri: 'tipo/otra', scheduling_url: 'https://calendly.com/alipro/otra' },
      { uri: 'tipo/reunion', scheduling_url: 'https://calendly.com/alipro/reunion', locations: [{ kind: 'google_conference' }] },
    ] }
    respuestas['/invitees'] = {}
    respuestas['/scheduled_events/abc/cancellation'] = {}
  })

  it('agenda en la reunión del link público, con el lugar que ella define', async () => {
    const { POST } = await import('@/app/api/admin/reuniones/route')
    expect((await POST(post(nueva))).status).toBe(201)
    expect(enviado()).toMatchObject({ ruta: '/invitees', cuerpo: {
      event_type: 'tipo/reunion', start_time: nueva.inicio, location: { kind: 'google_conference' },
      invitee: { name: 'Ana', email: 'ana@ejemplo.com' }, tracking: { utm_source: 'crm' },
      questions_and_answers: [{ question: 'WhatsApp', answer: '11', position: 1 }],
    } })
  })

  it('cancela con el motivo', async () => {
    const { POST } = await import('@/app/api/admin/reuniones/cancelar/route')
    expect((await POST(post({ eventoId: 'abc', motivo: 'Feriado' }))).status).toBe(200)
    expect(enviado()).toEqual({ ruta: '/scheduled_events/abc/cancellation', cuerpo: { reason: 'Feriado' } })
  })

  describe('cambiar el horario', () => {
    const cambio = { eventoId: '1', uri: 'inv/ana', inicio: '2027-01-07T13:30:00.000Z', respuestas: nueva.respuestas }
    const cambiar = async (cuerpo: unknown) => (await import('@/app/api/admin/reuniones/reprogramar/route')).POST(post(cuerpo))
    const posts = () => mockFetch.mock.calls.filter(([, i]) => i?.method === 'POST')
      .map(([u, i]) => [u.pathname, JSON.parse(i!.body as string)] as const)

    it('agenda la nueva con los datos de la anterior y después cancela la vieja', async () => {
      respuestas['/scheduled_events/1/cancellation'] = {}
      expect(await (await cambiar(cambio)).json()).toEqual({ data: { anteriorCancelada: true } })
      const [crear, cancelar] = posts()
      expect(crear).toMatchObject(['/invitees', {
        start_time: cambio.inicio, invitee: { name: 'ana', email: 'X@Y.com' },
        tracking: { utm_source: 'crm', utm_term: 'inv/ana', utm_content: 'lead-1' },
      }])
      expect(cancelar![0]).toBe('/scheduled_events/1/cancellation')
      expect(cancelar![1].reason).toContain('07/01/2027 10:30')
    })

    it('si la nueva no se puede agendar, no cancela la anterior', async () => {
      delete respuestas['/invitees']
      expect((await cambiar(cambio)).status).toBe(502)
      expect(posts().map(([ruta]) => ruta)).toEqual(['/invitees'])
    })

    it('avisa si la anterior quedó sin cancelar', async () => {
      expect(await (await cambiar(cambio)).json()).toEqual({ data: { anteriorCancelada: false } })
    })

    it('no toca nada si la reserva ya no está activa o no es admin', async () => {
      expect((await cambiar({ ...cambio, eventoId: '2', uri: 'inv/beto' })).status).toBe(409)
      mockAuth.mockResolvedValue({ user: { id: 'u', role: 'agent' } })
      expect((await cambiar(cambio)).status).toBe(403)
      expect(posts()).toEqual([])
    })

    it('la anterior figura como reprogramada, no como cancelada', async () => {
      respuestas['/scheduled_events/1/invitees'] = { collection: [
        invitado('ana', { tracking: { utm_source: 'crm', utm_term: 'inv/beto' } }),
      ] }
      const { listarReservas } = await import('@/lib/calendly/api')
      const r = await listarReservas(new Date(0), new Date(1))
      expect(r.map((x) => [x.nombre, x.estado, x.anteriorUri])).toEqual([
        ['ana', 'activa', 'inv/beto'], ['beto', 'reprogramada', null], ['caro', 'reprogramada', null],
      ])
    })
  })

  it('sin motivo manda uno, porque Calendly lo exige', async () => {
    const { POST } = await import('@/app/api/admin/reuniones/cancelar/route')
    expect((await POST(post({ eventoId: 'abc', motivo: '  ' }))).status).toBe(200)
    expect(enviado().cuerpo).toEqual({ reason: 'Tuvimos que cancelar esta reunión.' })
  })

  it('con datos inválidos o sin ser admin no llega a Calendly', async () => {
    const crear = (await import('@/app/api/admin/reuniones/route')).POST
    const cancelar = (await import('@/app/api/admin/reuniones/cancelar/route')).POST
    expect((await crear(post({ ...nueva, email: 'x' }))).status).toBe(400)
    expect((await cancelar(post({ eventoId: '../users/me' }))).status).toBe(400)
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'agent' } })
    expect((await crear(post(nueva))).status).toBe(403)
    expect((await cancelar(post({ eventoId: 'abc' }))).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

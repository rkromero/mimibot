/**
 * Asignación masiva de leads:
 *  - leadsACambiar (pura): solo cambian los que no están ya con el destino
 *  - POST /api/leads/asignar: 401 sin sesión, 403 si no es admin, 400 body
 *    inválido, 200 delega en asignarLeads con IDs deduplicados
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockAuth, mockAsignar } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockAsignar: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mockAuth }))
vi.mock('@/lib/leads/asignar-masivo', async (orig) => ({
  ...(await orig<typeof import('@/lib/leads/asignar-masivo')>()),
  asignarLeads: mockAsignar,
}))
vi.mock('@/db', () => ({ db: {} }))

import { POST } from '@/app/api/leads/asignar/route'
import { leadsACambiar } from '@/lib/leads/asignar-masivo'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const L1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const L2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'

function req(body: unknown) {
  return new NextRequest('http://localhost/api/leads/asignar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('leadsACambiar', () => {
  it('saltea los que ya tienen ese asignado', () => {
    const r = leadsACambiar([
      { id: L1, assignedTo: A },
      { id: L2, assignedTo: B },
    ], A)
    expect(r.map((l) => l.id)).toEqual([L2])
  })

  it('desasignar solo toca los que tienen dueño', () => {
    const r = leadsACambiar([
      { id: L1, assignedTo: null },
      { id: L2, assignedTo: B },
    ], null)
    expect(r.map((l) => l.id)).toEqual([L2])
  })
})

describe('POST /api/leads/asignar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: A, role: 'admin' } })
    mockAsignar.mockResolvedValue({ asignados: 2, sinCambios: 0, noEncontrados: 0 })
  })

  it('401 sin sesión', async () => {
    mockAuth.mockResolvedValueOnce(null)
    const res = await POST(req({ leadIds: [L1], assignedTo: B }))
    expect(res.status).toBe(401)
  })

  it.each(['agent', 'gerente', 'vendedor', 'rtv'])('403 para %s', async (role) => {
    mockAuth.mockResolvedValueOnce({ user: { id: A, role } })
    const res = await POST(req({ leadIds: [L1], assignedTo: B }))
    expect(res.status).toBe(403)
    expect(mockAsignar).not.toHaveBeenCalled()
  })

  it('400 sin leads', async () => {
    const res = await POST(req({ leadIds: [], assignedTo: B }))
    expect(res.status).toBe(400)
  })

  it('400 con ids inválidos', async () => {
    const res = await POST(req({ leadIds: ['x'], assignedTo: B }))
    expect(res.status).toBe(400)
  })

  it('200 y deduplica los ids', async () => {
    const res = await POST(req({ leadIds: [L1, L2, L1], assignedTo: B }))
    expect(res.status).toBe(200)
    expect(mockAsignar).toHaveBeenCalledWith({ leadIds: [L1, L2], assignedTo: B, actorId: A })
    const json = await res.json() as { data: { asignados: number } }
    expect(json.data.asignados).toBe(2)
  })

  it('acepta assignedTo null (desasignar)', async () => {
    const res = await POST(req({ leadIds: [L1], assignedTo: null }))
    expect(res.status).toBe(200)
    expect(mockAsignar).toHaveBeenCalledWith({ leadIds: [L1], assignedTo: null, actorId: A })
  })
})

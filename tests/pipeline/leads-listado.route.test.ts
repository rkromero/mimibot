/** GET /api/leads — el Listado filtra por texto y las etapas cerradas traen los cerrados. */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

const { mockAuth, mockSelect, mockEtapa, wheres } = vi.hoisted(() => ({
  mockAuth: vi.fn(), mockSelect: vi.fn(), mockEtapa: vi.fn(), wheres: [] as unknown[],
}))
vi.mock('@/lib/auth', () => ({ auth: mockAuth }))
vi.mock('@/db', () => ({ db: { select: mockSelect, query: { pipelineStages: { findFirst: mockEtapa } } } }))

function chain() {
  const c: Record<string, unknown> = {}
  for (const m of ['from', 'leftJoin', 'innerJoin', 'orderBy', 'limit']) c[m] = () => c
  c['where'] = (w: unknown) => { wheres.push(w); return c }
  c['then'] = (res: (v: unknown[]) => unknown) => Promise.resolve([]).then(res)
  return c
}

const STAGE = '11111111-1111-4111-8111-111111111111'
async function pedir(qs: string) {
  const { GET } = await import('@/app/api/leads/route')
  const res = await GET(new NextRequest(`http://localhost/api/leads?${qs}`))
  expect(res.status).toBe(200)
  return new PgDialect().sqlToQuery(wheres.at(-1) as SQL)
}

beforeEach(() => {
  wheres.length = 0
  mockSelect.mockImplementation(chain)
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'admin' } })
  mockEtapa.mockResolvedValue({ isTerminal: false, isWon: false })
})

describe('GET /api/leads', () => {
  it('el Listado aplica el texto buscado y solo trae abiertos', async () => {
    const q = await pedir('search=panaderia')
    expect(q.params).toContain('%panaderia%')
    expect(q.sql).toContain('"is_open"')
  })

  it('busca por teléfono aunque esté escrito con guiones', async () => {
    expect((await pedir('search=11%204444-3333')).params).toContain('%1144443333%')
  })

  it('una etapa abierta no muestra cerrados; una cerrada sí', async () => {
    expect((await pedir(`stageId=${STAGE}`)).sql).toContain('"is_open"')
    mockEtapa.mockResolvedValue({ isTerminal: true, isWon: false })
    expect((await pedir(`stageId=${STAGE}`)).sql).not.toContain('"is_open"')
  })
})

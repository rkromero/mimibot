/**
 * Al reasignar un lead, el cliente vinculado pasa al nuevo dueño (si era del
 * dueño anterior o no tenía dueño). Sin esto el agente nuevo ve la tarjeta
 * pero no el chat: la conversación se autoriza por el dueño del cliente.
 */
import { describe, it, expect, vi } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

vi.mock('@/db', () => ({ db: {} }))

import { moverClienteVinculado } from '@/lib/leads/mover-cliente-vinculado'

const LEAD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const TEO = '11111111-1111-4111-8111-111111111111'
const JULIAN = '22222222-2222-4222-8222-222222222222'

function ejecutor() {
  const execute = vi.fn().mockResolvedValue([])
  const render = () => new PgDialect().sqlToQuery(execute.mock.calls[0]![0] as SQL)
  return { execute, render }
}

describe('moverClienteVinculado', () => {
  it('mueve el cliente del lead (por lead_id o por la conversación) al nuevo dueño', async () => {
    const e = ejecutor()
    await moverClienteVinculado(e as never, { leadId: LEAD, anterior: TEO, nuevo: JULIAN })

    expect(e.execute).toHaveBeenCalledTimes(1)
    const q = e.render()
    expect(q.sql).toMatch(/UPDATE clientes/)
    expect(q.sql).toMatch(/lead_id = \$\d+::uuid/)
    expect(q.sql).toMatch(/FROM conversations/)
    expect(q.sql).toMatch(/asignado_a IS NULL OR asignado_a = \$\d+::uuid/)
    expect(q.params[0]).toBe(JULIAN)
    expect(q.params).toContain(TEO)
    expect(q.params).toContain(LEAD)
  })

  it('si el lead no tenía dueño, sólo toma clientes sin dueño', async () => {
    const e = ejecutor()
    await moverClienteVinculado(e as never, { leadId: LEAD, anterior: null, nuevo: JULIAN })

    const q = e.render()
    expect(q.sql).toMatch(/asignado_a IS NULL\s*\)/)
    expect(q.params).not.toContain(TEO)
  })

  it('desasignar el lead no deja al cliente sin dueño', async () => {
    const e = ejecutor()
    await moverClienteVinculado(e as never, { leadId: LEAD, anterior: TEO, nuevo: null })
    expect(e.execute).not.toHaveBeenCalled()
  })

  it('sin cambio de dueño no toca nada', async () => {
    const e = ejecutor()
    await moverClienteVinculado(e as never, { leadId: LEAD, anterior: JULIAN, nuevo: JULIAN })
    expect(e.execute).not.toHaveBeenCalled()
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  lead: vi.fn(), conv: vi.fn(), mensajes: vi.fn(), set: vi.fn(), returning: vi.fn(), create: vi.fn(), publish: vi.fn(),
}))
vi.mock('@/db', () => ({
  db: {
    query: { leads: { findFirst: m.lead }, conversations: { findFirst: m.conv }, messages: { findMany: m.mensajes } },
    update: () => ({ set: (v: unknown) => { m.set(v); return { where: () => ({ returning: m.returning }) } } }),
  },
}))
vi.mock('@/lib/claude/client', () => ({ anthropic: { messages: { create: m.create } }, BOT_MODEL: 'x', BOT_THINKING: {} }))
vi.mock('@/lib/claude/retry', () => ({ withRetry: (fn: () => unknown) => fn() }))
vi.mock('@/lib/realtime/broker', () => ({ publishCrmEvent: m.publish }))

import { arquetipoDeCampos, armarEntradaArquetipo, leerRespuestaArquetipo } from '@/lib/leads/arquetipo'
import { identificarArquetipo } from '@/lib/leads/arquetipo.service'

const msg = (direction: string, body: string | null, contentType = 'text') => ({ direction, body, contentType })
const responde = (text: string) => m.create.mockResolvedValue({ content: [{ type: 'text', text }] })

describe('leerRespuestaArquetipo', () => {
  it('acepta JSON con texto alrededor y rechaza códigos inventados o texto roto', () => {
    expect(leerRespuestaArquetipo('```json\n{"arquetipo":"distribuidor","motivo":"Reparte golosinas"}\n```'))
      .toEqual({ arquetipo: 'distribuidor', motivo: 'Reparte golosinas' })
    expect(leerRespuestaArquetipo('{"arquetipo":"vip","motivo":"x"}')).toBeNull()
    expect(leerRespuestaArquetipo('{"arquetipo":')).toBeNull()
    expect(leerRespuestaArquetipo('no sé')).toBeNull()
  })
})

describe('arquetipoDeCampos', () => {
  it('ignora valores desconocidos y distingue lo manual', () => {
    expect(arquetipoDeCampos(null)).toBeNull()
    expect(arquetipoDeCampos({ arquetipo: 'constructor' })).toBeNull()
    expect(arquetipoDeCampos({ arquetipo: 'empresa', arquetipoPor: 'manual' })).toMatchObject({ codigo: 'empresa', manual: true, motivo: null })
  })
})

describe('armarEntradaArquetipo', () => {
  it('junta formulario y charla, sin notas internas', () => {
    const t = armarEntradaArquetipo({
      empresa: 'La Heladería',
      campos: { cantidad: '300 a 1.000 u./mes', utm_source: 'fb' },
      mensajes: [msg('outbound', 'Resumen interno', 'internal_note'), msg('inbound', 'Tengo una heladería')],
    })
    expect(t).toContain('empresa: La Heladería')
    expect(t).toContain('CLIENTE: Tengo una heladería')
    expect(t).not.toContain('Resumen interno')
    expect(t).not.toContain('utm_source')
  })
  it('sin mensajes de la persona no hay nada que clasificar', () => {
    expect(armarEntradaArquetipo({ empresa: null, campos: {}, mensajes: [msg('outbound', 'Hola')] })).toBeNull()
  })
})

describe('identificarArquetipo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.lead.mockResolvedValue({ empresa: null, customFields: {} })
    m.conv.mockResolvedValue({ id: 'c1' })
    m.mensajes.mockResolvedValue([msg('inbound', 'Soy distribuidor')])
    m.returning.mockResolvedValue([{ assignedTo: 'u1', stageId: 's1' }])
  })

  it('guarda lo que identificó y refresca el tablero', async () => {
    responde('{"arquetipo":"distribuidor","motivo":"Dice que es distribuidor"}')
    expect(await identificarArquetipo('l1')).toBe('distribuidor')
    expect(m.set).toHaveBeenCalledTimes(1)
    expect(m.publish).toHaveBeenCalledTimes(1)
  })
  it('no toca lo elegido a mano ni gasta una llamada', async () => {
    m.lead.mockResolvedValue({ empresa: null, customFields: { arquetipo: 'mostrador', arquetipoPor: 'manual' } })
    expect(await identificarArquetipo('l1')).toBeNull()
    expect(m.create).not.toHaveBeenCalled()
  })
  it('si Claude falla o responde mal, no lanza ni guarda', async () => {
    m.create.mockRejectedValue(new Error('529'))
    expect(await identificarArquetipo('l1')).toBeNull()
    responde('cualquier cosa')
    expect(await identificarArquetipo('l1')).toBeNull()
    expect(m.set).not.toHaveBeenCalled()
  })
})

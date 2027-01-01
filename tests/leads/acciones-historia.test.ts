import { describe, it, expect } from 'vitest'
import { accionPrincipal } from '@/lib/leads/acciones'
import { eventoDeActividad, unirHistoria, type EventoHistoria } from '@/lib/leads/historia'

const lead = (slug: string, extra = {}) => ({
  isOpen: true, stage: { slug }, recordatorioAt: null, muestraEntregadaAt: null, muestraAvisadaAt: null, ...extra,
})

describe('accionPrincipal', () => {
  it.each([
    ['nuevo', 'cotizar'], ['propuesta', 'muestra'], ['muestra-enviada', 'pedido'], ['pedido-a-cargar', 'pedido'], ['agendar-llamada', 'recordar'],
  ])('en %s destaca %s', (slug, esperado) => expect(accionPrincipal(lead(slug))).toBe(esperado))

  it('avisar la muestra le gana a la etapa', () => {
    expect(accionPrincipal(lead('propuesta', { muestraEntregadaAt: new Date() }))).toBe('avisar-muestra')
  })
  it('en un lead cerrado no destaca nada', () => {
    expect(accionPrincipal(lead('perdido', { isOpen: false }))).toBeNull()
  })
})

describe('historia del lead', () => {
  const nombres = { etapas: new Map([['e1', 'Perdido']]), personas: new Map([['u1', 'Ana']]) }
  const fila = (action: string, metadata: unknown) => ({ id: 'a', action, metadata, createdAt: new Date('2027-01-01T12:00:00Z'), quien: 'Ana' })

  it('cuenta a qué etapa pasó y el motivo', () => {
    const e = eventoDeActividad(fila('stage_changed', { toStageId: 'e1', motivoPerdida: 'precio', detalle: 'muy caro' }), nombres)
    expect(e?.titulo).toBe('Pasó a Perdido')
    expect(e?.detalle).toContain('muy caro')
  })
  it('esconde lo interno del seguimiento', () => {
    expect(eventoDeActividad(fila('follow_up_scheduled', {}), nombres)).toBeNull()
  })
  it('ordena de nuevo a viejo y no repite la misma nota', () => {
    const e = (id: string, titulo: string, fecha: string): EventoHistoria => ({ id, tipo: 'nota', titulo, detalle: null, quien: null, fecha })
    const r = unirHistoria([
      e('1', 'Hola', '2027-01-01T10:00:00.000Z'), e('2', 'Chau', '2027-01-01T11:00:00.000Z'),
      e('3', 'Hola', '2027-01-01T10:00:20.000Z'), e('4', 'Hola', '2026-12-31T10:00:00.000Z'),
    ])
    expect(r.map((x) => x.id)).toEqual(['2', '3', '4'])
  })
})

it('no muestra avisos internos sin texto', () => {
  const fila = { id: 'a', action: 'note_added', metadata: { sistema: true, nivel: 1 }, createdAt: new Date(), quien: null }
  expect(eventoDeActividad(fila, { etapas: new Map(), personas: new Map() })).toBeNull()
})

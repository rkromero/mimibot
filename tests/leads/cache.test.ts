import { describe, it, expect } from 'vitest'
import { pertenece, reubicarLead, type PaginasLeads } from '@/lib/leads/cache'
import type { LeadWithContact } from '@/types/db'

const lead = (id: string, dia: number, extra = {}) => ({
  id, updatedAt: new Date(Date.UTC(2027, 0, dia)), cierreAt: null, isOpen: true, stageId: 'e1', stage: { isTerminal: false }, ...extra,
}) as unknown as LeadWithContact
const paginas = (p: LeadWithContact[][], cursor: string | null = null): PaginasLeads => ({
  pages: p.map((data, i) => ({ data, nextCursor: i < p.length - 1 ? 'x' : cursor })), pageParams: p.map(() => null),
})
const ids = (p: PaginasLeads) => p.pages.map((x) => x.data.map((l) => l.id))

describe('reubicarLead', () => {
  const base = paginas([[lead('a', 9), lead('b', 8)], [lead('c', 5)]])
  it('sube el que se movió, sin duplicarlo', () => {
    expect(ids(reubicarLead(base, 'c', lead('c', 10)))).toEqual([['c', 'a', 'b'], []])
  })
  it('lo saca si ya no va en esa lista', () => expect(ids(reubicarLead(base, 'a', null))).toEqual([['b'], ['c']]))
  it('no agrega al final uno que va a venir en otra página', () => {
    expect(ids(reubicarLead(paginas([[lead('a', 9)]], 'x'), 'z', lead('z', 1)))).toEqual([['a']])
  })
})

it('pertenece: los cerrados solo van en su etapa terminal', () => {
  expect(pertenece('all', lead('a', 1))).toBe(true)
  expect(pertenece('all', lead('a', 1, { isOpen: false }))).toBe(false)
  expect(pertenece('e1', lead('a', 1, { isOpen: false }))).toBe(false)
  expect(pertenece('e1', lead('a', 1, { isOpen: false, stage: { isTerminal: true } }))).toBe(true)
})

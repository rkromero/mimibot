import { describe, it, expect } from 'vitest'
import { reubicarConversacion, type ItemInbox, type PaginasInbox } from '@/lib/inbox/cache'
import { unirPaginas, type PaginaMensajes } from '@/lib/inbox/mensajes'

const item = (id: string, dia: number) => ({ conversationId: id, lastMessageAt: new Date(Date.UTC(2027, 0, dia)).toISOString() }) as ItemInbox
const msg = (...ids: string[]) => ({ data: ids.map((id) => ({ id })), citados: [], hayMas: true }) as unknown as PaginaMensajes

describe('Inbox', () => {
  it('la conversación con mensaje nuevo pasa arriba de todo', () => {
    const p: PaginasInbox = { pages: [{ data: [item('a', 9), item('b', 8)], page: 1, hayMas: false }], pageParams: [1] }
    expect(reubicarConversacion(p, 'b', item('b', 10)).pages[0]!.data.map((i) => i.conversationId)).toEqual(['b', 'a'])
    expect(reubicarConversacion(p, 'a', null).pages[0]!.data.map((i) => i.conversationId)).toEqual(['b'])
  })
  it('une las páginas del chat del más viejo al más nuevo, sin repetidos', () => {
    expect(unirPaginas([msg('3', '4'), msg('1', '2', '3')]).map((m) => m.id)).toEqual(['1', '2', '3', '4'])
  })
})

import type { MessageWithAttachments } from '@/types/db'

/** Respuesta de GET /api/conversations/[id]/messages: 50 mensajes, del más viejo al más nuevo. */
export type PaginaMensajes = { data: MessageWithAttachments[]; citados: MessageWithAttachments[]; hayMas: boolean }

/** Las páginas vienen de la más nueva a la más vieja: se dan vuelta y se sacan los repetidos. */
export function unirPaginas(paginas: PaginaMensajes[]): MessageWithAttachments[] {
  const porId = new Map<string, MessageWithAttachments>()
  for (const p of [...paginas].reverse()) for (const m of p.data) porId.set(m.id, m)
  return [...porId.values()]
}

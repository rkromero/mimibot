/**
 * Conversaciones cargadas en el Inbox. Cuando entra un mensaje se trae solo esa
 * conversación y pasa arriba de todo, sin volver a pedir la lista.
 */
import type { InfiniteData, QueryClient } from '@tanstack/react-query'

export type PestanaInbox = 'mine' | 'unassigned' | 'all'
export type FiltroInbox = { filter: PestanaInbox; search: string; sinLeer: boolean }

export type ItemInbox = {
  conversationId: string
  tipo: 'cliente' | 'lead'
  leadId: string | null
  clienteId: string | null
  nombre: string
  /** Empresa / marca del lead o del cliente */
  empresa: string | null
  contactPhone: string | null
  unreadCount: number
  lastMessageAt: string | null
  lastMessageBody: string | null
  lastMessageType: string | null
  assignedUserName: string | null
  assignedUserColor: string | null
  assignedUserId: string | null
  botEnabled: boolean | null
  /** Recordatorio de llamada del lead abierto (YYYY-MM-DD) */
  recordatorioAt: string | null
  recordatorioNota: string | null
}
export type PaginaInbox = { data: ItemInbox[]; page: number; hayMas: boolean }
export type PaginasInbox = InfiniteData<PaginaInbox, number>

export const claveLista = (f: FiltroInbox) => ['inbox', 'lista', f] as const
export const CLAVE_CONTEOS = ['inbox', 'conteos'] as const
export const claveSuelta = (id: string) => ['inbox', 'suelta', id] as const

export async function traerInbox(params: Record<string, string | undefined>): Promise<PaginaInbox> {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v)
  const res = await fetch(`/api/inbox?${sp.toString()}`)
  if (!res.ok) throw new Error('Error al cargar el Inbox')
  return res.json() as Promise<PaginaInbox>
}

export const paramsDeFiltro = (f: FiltroInbox) => ({
  filter: f.filter,
  search: f.search || undefined,
  sinLeer: f.sinLeer ? 'true' : undefined,
})

const fecha = (i: ItemInbox) => (i.lastMessageAt ? Date.parse(i.lastMessageAt) : 0)

/** Saca la conversación y, si sigue yendo en esta lista (`item`), la pone donde le toca por fecha. */
export function reubicarConversacion(paginas: PaginasInbox, id: string, item: ItemInbox | null): PaginasInbox {
  const pages = paginas.pages.map((p) => ({ ...p, data: p.data.filter((i) => i.conversationId !== id) }))
  if (item) {
    const t = fecha(item)
    const pagina = pages.find((p) => p.data.some((i) => fecha(i) <= t))
    const ultima = pages.at(-1)
    if (pagina) pagina.data.splice(pagina.data.findIndex((i) => fecha(i) <= t), 0, item)
    else if (ultima && !ultima.hayMas) ultima.data.push(item)
  }
  return { ...paginas, pages }
}

/** Conversaciones de todas las páginas, sin repetir las que cambiaron de lugar entre un pedido y otro. */
export function itemsDe(paginas: { pages: PaginaInbox[] } | undefined): ItemInbox[] {
  const vistos = new Map<string, ItemInbox>()
  for (const i of paginas?.pages.flatMap((p) => p.data) ?? []) if (!vistos.has(i.conversationId)) vistos.set(i.conversationId, i)
  return [...vistos.values()]
}

async function refrescarAhora(qc: QueryClient, id: string, abierta: boolean) {
  void qc.invalidateQueries({ queryKey: CLAVE_CONTEOS })
  void qc.invalidateQueries({ queryKey: claveSuelta(id) })
  void qc.invalidateQueries({ queryKey: ['inbox', 'lista'], refetchType: 'none', type: 'inactive' })
  const activas = qc.getQueryCache().findAll({ queryKey: ['inbox', 'lista'] }).filter((c) => c.isActive() && c.state.data)
  await Promise.all(activas.map(async (c) => {
    const f = c.queryKey[2] as FiltroInbox
    // La que se está mirando queda en "No leídos" aunque abrirla la haya marcado leída
    const { data } = await traerInbox({ ...paramsDeFiltro({ ...f, sinLeer: f.sinLeer && !abierta }), conversation: id })
    qc.setQueryData<PaginasInbox>(c.queryKey, (v) => v && reubicarConversacion(v, id, data[0] ?? null))
  }))
}

const pendientes = new Map<string, ReturnType<typeof setTimeout>>()

/** Vuelve a traer una sola conversación. Varios avisos seguidos de la misma son un solo pedido. */
export function refrescarConversacion(qc: QueryClient, id: string, abierta = false): void {
  clearTimeout(pendientes.get(id))
  pendientes.set(id, setTimeout(() => {
    pendientes.delete(id)
    refrescarAhora(qc, id, abierta).catch(() => void qc.invalidateQueries({ queryKey: ['inbox'] }))
  }, 300))
}

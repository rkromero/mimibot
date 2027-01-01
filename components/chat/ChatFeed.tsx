'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import MessageBubble from './MessageBubble'
import { refrescarConversacion } from '@/lib/inbox/cache'
import { unirPaginas, type PaginaMensajes } from '@/lib/inbox/mensajes'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'

export default function ChatFeed({ conversationId }: { conversationId: string }) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // Conversación para la que ya se hizo el salto inicial al último mensaje
  const saltoInicialRef = useRef<string | null>(null)
  // true mientras el usuario está mirando el final del chat
  const pegadoAlFondoRef = useRef(true)
  // Primer mensaje a la vista y a qué distancia del borde está
  const anclaRef = useRef<{ id: string; arriba: number } | null>(null)
  const queryClient = useQueryClient()

  const { data, isLoading, isError, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['messages', conversationId],
    queryFn: async ({ pageParam }) => {
      const res = await fetch(`/api/conversations/${conversationId}/messages${pageParam ? `?antes=${pageParam}` : ''}`)
      if (!res.ok) throw new Error('Error al cargar mensajes')
      return res.json() as Promise<PaginaMensajes>
    },
    initialPageParam: null as string | null,
    // La página siguiente es la de mensajes más viejos
    getNextPageParam: (ultima): string | null => (ultima.hayMas ? ultima.data[0]?.id ?? null : null),
    staleTime: 10_000,
  })
  const messages = useMemo(() => unirPaginas(data?.pages ?? []), [data])
  const ultimoId = messages[messages.length - 1]?.id
  const ultimoEsMio = messages[messages.length - 1]?.direction === 'outbound'

  // Marcar como leído al abrir y bajar el contador de esta conversación
  useEffect(() => {
    void (async () => {
      await fetch(`/api/conversations/${conversationId}/read`, { method: 'POST' })
      refrescarConversacion(queryClient, conversationId, true)
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread'] })
    })()
  }, [conversationId, queryClient])

  // Mensaje nuevo o cambio de tildes en esta conversación
  const onEventoCrm = useCallback((ev: Record<string, unknown>) => {
    if (ev.conversationId !== conversationId) return
    if (ev.type !== 'new_message' && ev.type !== 'message_status') return
    void queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
    if (ev.type === 'new_message') void queryClient.invalidateQueries({ queryKey: ['apertura', conversationId] })
  }, [conversationId, queryClient])
  useCrmEvents(true, onEventoCrm)

  // Al abrir un chat: saltar directo al último mensaje, sin animación y antes
  // de pintar. Cuando llegan mensajes nuevos después: scroll suave.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !ultimoId) return
    if (saltoInicialRef.current !== conversationId) {
      saltoInicialRef.current = conversationId
      pegadoAlFondoRef.current = true
      el.scrollTop = el.scrollHeight
      return
    }
    // Si está leyendo más arriba, un mensaje del cliente no lo saca de ahí
    if (pegadoAlFondoRef.current || ultimoEsMio) {
      pegadoAlFondoRef.current = true
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [conversationId, ultimoId, ultimoEsMio])

  // Leyendo mensajes viejos, lo que está a la vista no se mueve aunque entren
  // más arriba o terminen de cargar las fotos (Safari no lo hace solo).
  function anotarAncla() {
    const el = scrollRef.current
    if (!el) return
    const borde = el.getBoundingClientRect().top
    for (const nodo of el.querySelectorAll<HTMLElement>('[data-message-id]')) {
      const r = nodo.getBoundingClientRect()
      if (r.bottom <= borde) continue
      anclaRef.current = { id: nodo.dataset.messageId!, arriba: r.top - borde }
      return
    }
  }
  function volverAlAncla() {
    const el = scrollRef.current
    const ancla = anclaRef.current
    if (!el || !ancla || pegadoAlFondoRef.current) return
    const nodo = el.querySelector(`[data-message-id="${ancla.id}"]`)
    if (nodo) el.scrollTop += nodo.getBoundingClientRect().top - el.getBoundingClientRect().top - ancla.arriba
  }
  useLayoutEffect(volverAlAncla, [messages])

  function cargarViejos() {
    if (!hasNextPage || isFetchingNextPage) return
    void fetchNextPage()
  }

  function alScrollear() {
    const el = scrollRef.current
    if (!el) return
    pegadoAlFondoRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    anotarAncla()
    if (el.scrollTop < 300) cargarViejos()
  }

  // Imágenes/videos que terminan de cargar agrandan el chat: si el usuario
  // estaba al final, mantenerlo en el último mensaje.
  function alCargarMedia() {
    const el = scrollRef.current
    if (el && pegadoAlFondoRef.current) el.scrollTop = el.scrollHeight
    else volverAlAncla()
  }

  // Mensajes citados: se buscan por wamid entre los de la conversación
  const porWaId = new Map([...(data?.pages ?? []).flatMap((p) => p.citados), ...messages].filter((m) => m.waMessageId).map((m) => [m.waMessageId, m]))

  function irAMensaje(messageId: string) {
    const el = scrollRef.current?.querySelector(`[data-message-id="${messageId}"]`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.add('bg-accent')
    setTimeout(() => el.classList.remove('bg-accent'), 1500)
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Cargando mensajes...
      </div>
    )
  }

  if (isError && messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        No se pudieron cargar los mensajes.
        <button type="button" onClick={() => void refetch()} className="min-h-[44px] rounded-md border border-border px-4 text-foreground hover:bg-accent">Reintentar</button>
      </div>
    )
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        No hay mensajes aún.
      </div>
    )
  }

  return (
    <div
      ref={scrollRef}
      onScroll={alScrollear}
      onLoadCapture={alCargarMedia}
      onLoadedMetadataCapture={alCargarMedia}
      className="flex-1 overflow-y-auto px-4 py-3 space-y-2 [overflow-anchor:none]"
    >
      {hasNextPage && (
        <div className="flex justify-center py-1">
          <button type="button" onClick={cargarViejos} disabled={isFetchingNextPage} className="min-h-[44px] px-3 text-xs text-muted-foreground hover:text-foreground">
            {isFetchingNextPage ? 'Cargando mensajes anteriores...' : 'Ver mensajes anteriores'}
          </button>
        </div>
      )}
      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          message={msg}
          citado={msg.waContextId ? porWaId.get(msg.waContextId) ?? null : null}
          onIrACitado={irAMensaje}
        />
      ))}
      <div ref={bottomRef} />
    </div>
  )
}

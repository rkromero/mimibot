'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import MessageBubble from './MessageBubble'
import type { MessageWithAttachments } from '@/types/db'

export default function ChatFeed({ conversationId }: { conversationId: string }) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // Conversación para la que ya se hizo el salto inicial al último mensaje
  const saltoInicialRef = useRef<string | null>(null)
  // true mientras el usuario está mirando el final del chat
  const pegadoAlFondoRef = useRef(true)
  const queryClient = useQueryClient()

  const { data: messages, isLoading } = useQuery({
    queryKey: ['messages', conversationId],
    queryFn: async () => {
      const res = await fetch(`/api/conversations/${conversationId}/messages`)
      if (!res.ok) throw new Error('Error al cargar mensajes')
      const json = await res.json() as { data: MessageWithAttachments[] }
      return json.data
    },
    staleTime: 10_000,
  })

  // Marcar como leído al abrir y refrescar el inbox para bajar el contador
  useEffect(() => {
    void (async () => {
      await fetch(`/api/conversations/${conversationId}/read`, { method: 'POST' })
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread'] })
    })()
  }, [conversationId, queryClient])

  // SSE: invalidar cuando llega un mensaje nuevo a esta conversación
  useEffect(() => {
    const es = new EventSource('/api/realtime/stream')
    es.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data as string) as { type: string; conversationId?: string }
        if (event.conversationId !== conversationId) return
        if (event.type === 'new_message') {
          void queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
          void queryClient.invalidateQueries({ queryKey: ['apertura', conversationId] })
        } else if (event.type === 'message_status') {
          void queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
        }
      } catch {}
    }
    return () => es.close()
  }, [conversationId, queryClient])

  // Al abrir un chat: saltar directo al último mensaje, sin animación y antes
  // de pintar. Cuando llegan mensajes nuevos después: scroll suave.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !messages?.length) return
    if (saltoInicialRef.current !== conversationId) {
      saltoInicialRef.current = conversationId
      pegadoAlFondoRef.current = true
      el.scrollTop = el.scrollHeight
      return
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [conversationId, messages?.length])

  function alScrollear() {
    const el = scrollRef.current
    if (!el) return
    pegadoAlFondoRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  // Imágenes/videos que terminan de cargar agrandan el chat: si el usuario
  // estaba al final, mantenerlo en el último mensaje.
  function alCargarMedia() {
    const el = scrollRef.current
    if (el && pegadoAlFondoRef.current) el.scrollTop = el.scrollHeight
  }

  // Mensajes citados: se buscan por wamid entre los de la conversación
  const porWaId = new Map((messages ?? []).filter((m) => m.waMessageId).map((m) => [m.waMessageId, m]))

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

  if (!messages?.length) {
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
      className="flex-1 overflow-y-auto px-4 py-3 space-y-2"
    >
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

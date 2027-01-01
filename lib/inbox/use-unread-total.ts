'use client'

import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'

let espera: ReturnType<typeof setTimeout> | undefined

/**
 * Total de mensajes sin leer del inbox del usuario, para las burbujas del
 * menú (Sidebar y BottomNav) y la campanita. Vive actualizado sin F5:
 * - SSE (stream compartido): al llegar un mensaje nuevo se invalida y refetchea.
 * - ChatFeed invalida al marcar una conversación como leída.
 * - refetchInterval de red de seguridad por si el stream se corta.
 */
export function useInboxUnreadTotal(enabled: boolean): number {
  const queryClient = useQueryClient()

  const { data } = useQuery<number>({
    queryKey: ['inbox-unread'],
    queryFn: async () => {
      const res = await fetch('/api/inbox?soloNoLeidos=true')
      if (!res.ok) return 0
      const json = await res.json() as { total?: number }
      return json.total ?? 0
    },
    enabled,
    staleTime: 10_000,
    refetchInterval: 60_000,
  })

  // El menú, la barra del celular y la campanita usan esto a la vez: una tanda
  // de eventos es un solo pedido, y los tildes de enviado o leído no cambian nada.
  const onEvento = useCallback((ev: Record<string, unknown>) => {
    if (ev.type === 'message_status') return
    clearTimeout(espera)
    espera = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['inbox-unread'] }), 400)
  }, [queryClient])
  useCrmEvents(enabled, onEvento)

  return data ?? 0
}

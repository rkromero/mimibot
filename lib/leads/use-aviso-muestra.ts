'use client'

import { useCallback, useRef } from 'react'
import { useToast } from '@/components/shared/ToastProvider'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'

/** Cartel corto cuando fábrica entrega una muestra. La lista de las que faltan avisar está en Hoy. */
export function useAvisoMuestraDespachada(enabled: boolean) {
  const toast = useToast()
  // useToast devuelve un objeto nuevo en cada render: la referencia evita volver a suscribirse
  const ref = useRef(toast)
  ref.current = toast
  const onEvento = useCallback((ev: Record<string, unknown>) => {
    if (ev.type !== 'muestra_despachada') return
    const nombre = typeof ev.contactName === 'string' && ev.contactName ? ev.contactName : 'un lead'
    ref.current.info(
      ev.conFoto
        ? `Salió la muestra de ${nombre}. Avisale al cliente con la guía desde el lead.`
        : `Se entregó la muestra de ${nombre}.`,
      8000,
    )
  }, [])
  useCrmEvents(enabled, onEvento)
}

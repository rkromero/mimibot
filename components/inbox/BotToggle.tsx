'use client'

import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Bot } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import { cn } from '@/lib/utils'

export default function BotToggle({ leadId, botEnabled }: { leadId: string; botEnabled: boolean }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [localEnabled, setLocalEnabled] = useState(botEnabled)

  // El estado real cambia solo (el bot se apaga al derivar, se prende al
  // mandar la propuesta) y el componente se reutiliza al cambiar de
  // conversación: siempre se alinea con lo último que trajo el servidor.
  useEffect(() => {
    setLocalEnabled(botEnabled)
  }, [botEnabled, leadId])

  async function toggle() {
    const newVal = !localEnabled
    setLocalEnabled(newVal)
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botEnabled: newVal }),
      })
      if (!res.ok) throw new Error('no se pudo cambiar el bot')
    } catch {
      setLocalEnabled(!newVal)
      toast.error('No se pudo cambiar el bot. Probá de nuevo.')
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      void queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
    }
  }

  return (
    <button
      onClick={toggle}
      aria-pressed={localEnabled}
      className={cn(
        'flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors min-h-[44px] md:min-h-[32px]',
        localEnabled ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground',
      )}
    >
      <Bot size={14} />
      {localEnabled ? 'Bot prendido' : 'Bot apagado'}
    </button>
  )
}

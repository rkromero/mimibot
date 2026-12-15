'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/shared/ToastProvider'
import AsignadoChip from '@/components/shared/AsignadoChip'
import type { User } from '@/types/db'

type Props = {
  leadId: string | null | undefined
  /** Id del asignado actual; null = sin asignar */
  assignedTo: string | null | undefined
  nombre: string | null | undefined
  color?: string | null
  /** Solo el admin puede reasignar; el resto ve el chip de siempre */
  isAdmin: boolean
  className?: string
}

const SIN_ASIGNAR = '__none__'

/**
 * Chip "asignado a" que, para el admin, se puede tocar para elegir otro
 * vendedor. Usa el PATCH del lead: registra la actividad, mueve el cliente
 * vinculado y avisa en tiempo real.
 */
export default function AsignadoSelector({ leadId, assignedTo, nombre, color, isAdmin, className }: Props) {
  const queryClient = useQueryClient()
  const toast = useToast()

  // Misma query (y cache) que el filtro de agente del pipeline
  const agentsQuery = useQuery({
    queryKey: ['agents'],
    queryFn: async () => {
      const res = await fetch('/api/users?role=agent,vendedor,rtv,admin')
      if (!res.ok) return []
      const json = await res.json() as { data: User[] }
      return json.data
    },
    staleTime: 60_000,
    enabled: isAdmin && !!leadId,
  })

  const reasignar = useMutation({
    mutationFn: async (destino: string | null) => {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedTo: destino }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(json.error ?? 'No se pudo reasignar')
      }
      return destino
    },
    onSuccess: (destino) => {
      const nuevo = destino ? agentsQuery.data?.find((u) => u.id === destino)?.name ?? 'el vendedor' : null
      toast.success(nuevo ? `Asignado a ${nuevo}` : 'Quedó sin asignar')
      void queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      void queryClient.invalidateQueries({ queryKey: ['leads-col'] })
      void queryClient.invalidateQueries({ queryKey: ['leads-list'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo reasignar'),
  })

  if (!isAdmin || !leadId) return <AsignadoChip nombre={nombre} color={color} className={className} />

  const actual = assignedTo ?? SIN_ASIGNAR

  // Select nativo invisible encima del chip: en el celular abre el selector del sistema
  return (
    <span
      className={cn('relative inline-flex items-center shrink-0 cursor-pointer rounded hover:ring-1 hover:ring-border', className)}
      title="Cambiar a quién está asignado"
    >
      <AsignadoChip nombre={reasignar.isPending ? 'Asignando…' : nombre} color={color} className="pr-0.5" />
      <ChevronDown size={11} className="text-muted-foreground ml-0.5" />
      <select
        value={actual}
        disabled={reasignar.isPending}
        onChange={(e) => {
          const v = e.target.value
          if (v !== actual) reasignar.mutate(v === SIN_ASIGNAR ? null : v)
        }}
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        aria-label="Asignado a"
      >
        {assignedTo && !agentsQuery.data?.some((u) => u.id === assignedTo) && (
          <option value={assignedTo}>{nombre ?? 'Asignado actual'}</option>
        )}
        {(agentsQuery.data ?? []).map((u) => (
          <option key={u.id} value={u.id}>{u.name ?? u.email}</option>
        ))}
        <option value={SIN_ASIGNAR}>— Sin asignar —</option>
      </select>
    </span>
  )
}

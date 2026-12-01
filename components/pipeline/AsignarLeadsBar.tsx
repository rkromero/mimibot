'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import type { User } from '@/types/db'

type Props = {
  seleccionados: string[]
  onLimpiar: () => void
}

const SIN_ASIGNAR = '__none__'

/**
 * Barra fija abajo con la acción masiva sobre los leads tildados en la vista
 * de lista: elegir un agente y reasignarlos todos juntos (solo admin).
 */
export default function AsignarLeadsBar({ seleccionados, onLimpiar }: Props) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [destino, setDestino] = useState('')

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
  })

  const asignar = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/leads/asignar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadIds: seleccionados,
          assignedTo: destino === SIN_ASIGNAR ? null : destino,
        }),
      })
      const json = await res.json() as { data?: { asignados: number; sinCambios: number }; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudo asignar')
      return json.data
    },
    onSuccess: (r) => {
      const nombre = destino === SIN_ASIGNAR
        ? 'sin asignar'
        : agentsQuery.data?.find((u) => u.id === destino)?.name ?? 'el agente'
      const extra = r.sinCambios > 0 ? ` (${r.sinCambios} ya lo tenían)` : ''
      toast.success(
        destino === SIN_ASIGNAR
          ? `${r.asignados} leads quedaron sin asignar${extra}`
          : `${r.asignados} leads asignados a ${nombre}${extra}`,
      )
      void queryClient.invalidateQueries({ queryKey: ['leads-list'] })
      void queryClient.invalidateQueries({ queryKey: ['leads-col'] })
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      void queryClient.invalidateQueries({ queryKey: ['lead'] })
      setDestino('')
      onLimpiar()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo asignar'),
  })

  if (seleccionados.length === 0) return null

  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-32px)] max-w-xl">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-lg border border-border bg-card shadow-lg">
        <button
          type="button"
          onClick={onLimpiar}
          className="p-1 text-muted-foreground hover:text-foreground"
          aria-label="Quitar selección"
          title="Quitar selección"
        >
          <X size={16} />
        </button>
        <span className="text-sm font-medium text-foreground">
          {seleccionados.length} {seleccionados.length === 1 ? 'seleccionado' : 'seleccionados'}
        </span>
        <div className="flex items-center gap-2 ml-auto flex-1 sm:flex-none min-w-0">
          <select
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
            className="flex-1 sm:w-48 min-w-0 h-9 px-2 rounded-md border border-border bg-background text-sm"
            aria-label="Asignar a"
          >
            <option value="" disabled>Asignar a…</option>
            {(agentsQuery.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>{u.name ?? u.email}</option>
            ))}
            <option value={SIN_ASIGNAR}>— Sin asignar —</option>
          </select>
          <button
            type="button"
            disabled={!destino || asignar.isPending}
            onClick={() => asignar.mutate()}
            className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
          >
            {asignar.isPending ? 'Asignando…' : 'Asignar'}
          </button>
        </div>
      </div>
    </div>
  )
}

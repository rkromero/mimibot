'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ARQUETIPOS, CODIGOS_ARQUETIPO, arquetipoDeCampos } from '@/lib/leads/arquetipo'
import { cn } from '@/lib/utils'

type Props = { leadId: string; campos: unknown; mobile?: boolean }

/** Tipo de cliente en la ficha: lo pone el sistema al salir la propuesta y se corrige acá. */
export default function ArquetipoSelector({ leadId, campos, mobile }: Props) {
  const queryClient = useQueryClient()
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(false)
  const actual = arquetipoDeCampos(campos)

  async function guardar(codigo: string) {
    setGuardando(true)
    setError(false)
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arquetipo: codigo || null }),
      })
      if (!res.ok) throw new Error()
      await queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
      void queryClient.invalidateQueries({ queryKey: ['leads-col'] })
      void queryClient.invalidateQueries({ queryKey: ['leads-list'] })
    } catch {
      setError(true)
    } finally {
      setGuardando(false)
    }
  }

  const detalle = error
    ? 'No se pudo guardar. Probá de nuevo.'
    : !actual
      ? 'Se identifica solo al mandar la propuesta'
      : actual.manual
        ? 'Elegido a mano'
        : actual.motivo

  return (
    <div className="px-4 py-2 border-b border-border">
      <label className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground shrink-0">Arquetipo</span>
        <select
          value={actual?.codigo ?? ''}
          onChange={(e) => void guardar(e.target.value)}
          disabled={guardando}
          className={cn(
            'min-w-0 px-1.5 rounded border border-border bg-background text-foreground font-semibold',
            'focus:outline-none focus:ring-1 focus:ring-ring',
            mobile ? 'min-h-[44px] text-base' : 'py-1 text-xs',
          )}
        >
          <option value="">Sin identificar</option>
          {CODIGOS_ARQUETIPO.map((c) => <option key={c} value={c}>{ARQUETIPOS[c].nombre}</option>)}
        </select>
      </label>
      {detalle && <p className={cn('mt-1 text-xs', error ? 'text-destructive' : 'text-muted-foreground')}>{detalle}</p>}
    </div>
  )
}

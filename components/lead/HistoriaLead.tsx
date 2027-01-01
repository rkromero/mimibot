'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRightLeft, Cog, FileText, Mail, Package, StickyNote } from 'lucide-react'
import { formatFechaHoraAR } from '@/lib/dates'
import type { EventoHistoria, TipoEvento } from '@/lib/leads/historia'
import { cn } from '@/lib/utils'

const ICONO: Record<TipoEvento, React.ElementType> = {
  etapa: ArrowRightLeft, nota: StickyNote, propuesta: FileText, pedido: Package, mail: Mail, sistema: Cog,
}
const A_LA_VISTA = 6

/** Todo lo que pasó con el lead, en una sola línea de tiempo. Los mensajes están en el chat. */
export default function HistoriaLead({ leadId }: { leadId: string }) {
  const [todo, setTodo] = useState(false)
  const { data } = useQuery<EventoHistoria[]>({
    queryKey: ['activity', leadId],
    queryFn: async () => {
      const res = await fetch(`/api/leads/${leadId}/activity`)
      if (!res.ok) throw new Error('No se pudo cargar la historia')
      return ((await res.json()) as { data: EventoHistoria[] }).data
    },
    staleTime: 30_000,
  })
  if (!data?.length) return null

  return (
    <section className="px-4 pb-5">
      <h3 className="mb-2 text-sm font-semibold text-foreground">Historia</h3>
      <ol>
        {(todo ? data : data.slice(0, A_LA_VISTA)).map((e, i, lista) => {
          const Icono = ICONO[e.tipo]
          return (
            <li key={e.id} className="relative flex gap-2.5 pb-3">
              {i < lista.length - 1 && <span className="absolute left-[11px] top-6 bottom-0 w-px bg-border" aria-hidden />}
              <span className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                e.tipo === 'nota' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-muted text-muted-foreground',
              )}>
                <Icono size={12} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-sm text-foreground break-words">{e.titulo}</p>
                {e.detalle && <p className="text-xs text-muted-foreground break-words">{e.detalle}</p>}
                <p className="text-xs text-muted-foreground">{[formatFechaHoraAR(e.fecha, true), e.quien].filter(Boolean).join(', ')}</p>
              </div>
            </li>
          )
        })}
      </ol>
      {data.length > A_LA_VISTA && (
        <button type="button" onClick={() => setTodo((v) => !v)} className="min-h-[44px] md:min-h-0 text-sm text-muted-foreground hover:text-foreground">
          {todo ? 'Ver menos' : `Ver los ${data.length} movimientos`}
        </button>
      )}
    </section>
  )
}

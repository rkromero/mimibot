'use client'

import { useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from '@/lib/utils'
import AsignadoChip from '@/components/shared/AsignadoChip'
import ConfirmDeleteModal from '@/components/shared/ConfirmDeleteModal'
import { Trash2 } from 'lucide-react'
import GradoBadge from '@/components/shared/GradoBadge'
import RecordatorioChip from '@/components/shared/RecordatorioChip'
import { montoCorto } from '@/lib/leads/monto-corto'
import { queSigue } from '@/lib/leads/que-sigue'
import EsperaChip from './EsperaChip'
import { useSession } from 'next-auth/react'
import { useQueryClient } from '@tanstack/react-query'
import type { LeadWithContact } from '@/types/db'
import { nombreLead } from '@/lib/clientes/nombre'

type Props = {
  lead: LeadWithContact
  onClick?: () => void
  isDragging?: boolean
}

export default function LeadCard({ lead, onClick, isDragging }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging: isSortableDragging } =
    useSortable({ id: lead.id, data: { type: 'lead', stageId: lead.stageId } })

  const { data: session } = useSession()
  const isAdmin = session?.user?.role === 'admin'
  const variosVendedores = isAdmin || session?.user?.role === 'gerente'
  const nombre = nombreLead(lead.contact.name, lead.empresa)
  const sigue = queSigue(lead)
  const queryClient = useQueryClient()
  const [showConfirm, setShowConfirm] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  async function handleDelete() {
    setIsDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch(`/api/leads/${lead.id}`, { method: 'DELETE' })
      if (!res.ok) {
        setDeleteError(res.status === 403 ? 'Sin permisos para borrar.' : `Error ${res.status}. Intenta de nuevo.`)
        setIsDeleting(false)
        return
      }
      setShowConfirm(false)
      void queryClient.invalidateQueries({ queryKey: ['leads-col'] })
      void queryClient.invalidateQueries({ queryKey: ['leads-list'] })
    } catch {
      setDeleteError('Error de red. Intenta de nuevo.')
      setIsDeleting(false)
    }
  }

  return (
    <>
      <div
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
        onClick={onClick}
        className={cn(
          'group relative flex flex-col gap-1.5 px-3 py-2.5 rounded-md border bg-card cursor-pointer',
          'border-border hover:border-zinc-300 dark:hover:border-zinc-700',
          'transition-colors duration-100',
          (isDragging || isSortableDragging) && 'opacity-40 shadow-md',
          lead.unreadCount > 0 && 'border-l-2 border-l-primary',
        )}
      >
        {isAdmin && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              e.preventDefault()
              setShowConfirm(true)
            }}
            className="absolute top-1.5 right-1.5 p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-opacity duration-100 z-10"
            title="Borrar lead"
          >
            <Trash2 size={13} />
          </button>
        )}

        {/* Nombre y plata en juego */}
        <div className="flex items-start justify-between gap-2">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-semibold text-foreground leading-tight truncate">{nombre.principal}</span>
            <GradoBadge grado={lead.botGrado} score={lead.botScore} />
          </span>
          {!!lead.montoPropuesta && (
            <span
              className={cn('shrink-0 text-sm font-semibold text-foreground leading-tight tabular-nums whitespace-nowrap', isAdmin && 'group-hover:pr-5')}
              title="Total de la última propuesta enviada"
            >
              {montoCorto(lead.montoPropuesta)}
            </span>
          )}
        </div>
        {nombre.secundario && (
          <span className="text-xs text-muted-foreground leading-tight truncate -mt-0.5">{nombre.secundario}</span>
        )}

        {/* Estado: si es nuevo y en qué está la charla */}
        <div className="flex flex-wrap items-center gap-1">
          {!lead.vistoAt && (
            <span className="rounded px-1.5 py-0.5 text-xs font-semibold bg-emerald-600 text-white">Nuevo</span>
          )}
          <EsperaChip lead={lead} />
        </div>

        {/* Lo que ya está anotado para hacer */}
        {sigue && (
          <div className="flex items-center gap-1.5 min-w-0 text-xs text-foreground">
            <span className="text-muted-foreground shrink-0">Sigue:</span>
            {sigue.tipo === 'llamada' && lead.recordatorioAt && (
              <RecordatorioChip fecha={lead.recordatorioAt} nota={lead.recordatorioNota} />
            )}
            <span className="truncate">{sigue.texto}</span>
          </div>
        )}

        {/* De quién es (el vendedor solo ve los suyos) y no leídos */}
        {(variosVendedores || lead.unreadCount > 0) && (
          <div className="flex items-center justify-between gap-1.5">
            {variosVendedores ? <AsignadoChip nombre={lead.assignedUser?.name} color={lead.assignedUser?.avatarColor} /> : <span />}
            {lead.unreadCount > 0 && (
              <span
                className="text-xs font-medium text-primary-foreground bg-primary rounded-full px-1.5 py-0.5 min-w-[18px] text-center tabular-nums"
                aria-label={`${lead.unreadCount} sin leer`}
              >
                {lead.unreadCount > 99 ? '99+' : lead.unreadCount}
              </span>
            )}
          </div>
        )}
      </div>

      {showConfirm && (
        <ConfirmDeleteModal
          title="Borrar lead"
          description={`¿Borrar el lead de ${lead.contact.name}? Esta acción no se puede deshacer.`}
          warning={deleteError ?? undefined}
          onConfirm={() => { void handleDelete() }}
          onClose={() => { setShowConfirm(false); setDeleteError(null) }}
          isPending={isDeleting}
        />
      )}
    </>
  )
}

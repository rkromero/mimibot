'use client'

import { useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn, relativeTime, formatPhone } from '@/lib/utils'
import AsignadoChip from '@/components/shared/AsignadoChip'
import TagBadge from '@/components/shared/TagBadge'
import ConfirmDeleteModal from '@/components/shared/ConfirmDeleteModal'
import { Trash2, FlaskConical, ShoppingCart } from 'lucide-react'
import { arquetipoDeCampos } from '@/lib/leads/arquetipo'
import { TAG_NUEVO_PEDIDO } from '@/lib/leads/tag-nombres'
import GradoBadge from '@/components/shared/GradoBadge'
import RecordatorioChip from '@/components/shared/RecordatorioChip'
import { formatFechaInstanteAR } from '@/lib/dates'
import { esperaAvisoMuestra } from '@/lib/leads/muestra-aviso'
import { useSession } from 'next-auth/react'
import { useQueryClient } from '@tanstack/react-query'
import type { LeadWithContact } from '@/types/db'
import { nombreLead } from '@/lib/clientes/nombre'

type Props = {
  lead: LeadWithContact
  onClick?: () => void
  isDragging?: boolean
}

function messagePreview(lead: LeadWithContact): string {
  if (!lead.lastMessage) return 'Sin mensajes'
  const { body, contentType } = lead.lastMessage
  if (contentType === 'image') return 'Imagen'
  if (contentType === 'audio') return 'Audio'
  if (contentType === 'video') return 'Video'
  if (contentType === 'document') return 'Documento'
  return body?.slice(0, 60) ?? ''
}

export default function LeadCard({ lead, onClick, isDragging }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging: isSortableDragging } =
    useSortable({ id: lead.id, data: { type: 'lead', stageId: lead.stageId } })

  const { data: session } = useSession()
  const isAdmin = session?.user?.role === 'admin'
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

  const arquetipo = arquetipoDeCampos(lead.customFields)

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

        {/* Nombre + tiempo */}
        <div className="flex items-start justify-between gap-1">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-medium text-foreground leading-tight truncate">
              {nombreLead(lead.contact.name, lead.empresa).principal}
            </span>
            {!lead.vistoAt && (
              <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[11.5px] font-bold uppercase bg-emerald-500 text-white animate-pulse">
                Nuevo
              </span>
            )}
            <GradoBadge grado={lead.botGrado} score={lead.botScore} />
          </span>
          {lead.lastMessage?.sentAt && (
            <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
              {relativeTime(lead.lastMessage.sentAt)}
            </span>
          )}
        </div>
        {/* Con empresa arriba, la persona va debajo */}
        {nombreLead(lead.contact.name, lead.empresa).secundario && (
          <span className="text-xs text-muted-foreground leading-tight truncate -mt-0.5">
            {nombreLead(lead.contact.name, lead.empresa).secundario}
          </span>
        )}

        {/* Tipo de cliente: lo pone el sistema al salir la propuesta */}
        {arquetipo && arquetipo.codigo !== 'sin_definir' && (
          <span
            className="self-start px-1.5 py-0.5 rounded text-[12.65px] font-medium bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100"
            title={arquetipo.motivo ?? undefined}
          >
            {arquetipo.nombre}
          </span>
        )}

        {/* Muestra CDA entregada — fecha visible en la card para seguimiento rápido;
            "Sin avisar" mientras falte mandarle al cliente la guía de envío */}
        {lead.muestraEntregadaAt && (
          <span className="flex items-center gap-1 self-start">
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[12.65px] font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300"
              title={`Muestra entregada el ${formatFechaInstanteAR(lead.muestraEntregadaAt)}`}
            >
              <FlaskConical size={11} />
              Muestra {formatFechaInstanteAR(lead.muestraEntregadaAt, true)}
            </span>
            {esperaAvisoMuestra(lead) && (
              <span
                className="inline-flex items-center px-1.5 py-0.5 rounded text-[11.5px] font-bold uppercase bg-purple-600 text-white"
                title="Falta avisarle al cliente que salió la muestra"
              >
                Sin avisar
              </span>
            )}
          </span>
        )}

        {/* El bot tomó las cantidades del primer pedido: falta cargarlo y mandar la proforma */}
        {lead.tags.some((t) => t.name === TAG_NUEVO_PEDIDO) && (
          <span
            className="inline-flex items-center gap-1 self-start px-1.5 py-0.5 rounded text-[11.5px] font-bold uppercase bg-emerald-600 text-white"
            title="El cliente decidió el primer pedido por el chat: cargalo y mandale la proforma"
          >
            <ShoppingCart size={11} />
            Nuevo pedido
          </span>
        )}

        {/* Recordatorio de llamada: cuándo hay que volver a hablarle */}
        {lead.recordatorioAt && (
          <RecordatorioChip fecha={lead.recordatorioAt} nota={lead.recordatorioNota} className="self-start" />
        )}

        {/* Teléfono */}
        {lead.contact.phone && (
          <span className="text-xs text-muted-foreground">
            {formatPhone(lead.contact.phone)}
          </span>
        )}

        {/* Último mensaje */}
        <p className="text-xs text-muted-foreground leading-snug line-clamp-2">
          {messagePreview(lead)}
        </p>

        {/* Footer: agente + tags + no leídos */}
        <div className="flex items-center justify-between gap-1 mt-0.5">
          <div className="flex items-center gap-1 flex-wrap">
            {lead.tags.filter((t) => t.name !== TAG_NUEVO_PEDIDO).slice(0, 3).map((tag) => (
              <TagBadge key={tag.id} tag={tag} />
            ))}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {lead.unreadCount > 0 && (
              <span className="text-xs font-medium text-primary-foreground bg-primary rounded-full px-1.5 py-0.5 min-w-[18px] text-center tabular-nums">
                {lead.unreadCount > 99 ? '99+' : lead.unreadCount}
              </span>
            )}
            <AsignadoChip nombre={lead.assignedUser?.name} color={lead.assignedUser?.avatarColor} />
          </div>
        </div>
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

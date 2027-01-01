'use client'

import type { ReactNode } from 'react'
import AsignadoSelector from '@/components/shared/AsignadoSelector'
import GradoBadge from '@/components/shared/GradoBadge'
import TagBadge from '@/components/shared/TagBadge'
import BotToggle from '@/components/inbox/BotToggle'
import { labelMotivoPerdida } from '@/lib/leads/motivos-perdida'
import type { LeadTagRow, LeadWithContact, Tag } from '@/types/db'
import ArquetipoSelector from './ArquetipoSelector'
import { PropuestasList } from './CotizadorLead'
import EtapaLeadSelector from './EtapaLeadSelector'
import HistoriaLead from './HistoriaLead'
import LeadDetails from './LeadDetails'
import ResumenMails from './mails/ResumenMails'

type Props = {
  /** Las etiquetas vienen como filas de lead_tags (GET /api/leads/[id]) o ya planas */
  lead: Omit<LeadWithContact, 'tags'> & { tags: Tag[] | LeadTagRow[] }
  isAdmin: boolean
  /** Botones de acción (en el celular van en la hoja "Acciones") */
  acciones?: ReactNode
  onVerMails: () => void
}

/** Ficha del lead: columna izquierda en la compu, pestaña "Ficha" en el celular. */
export default function FichaLead({ lead, isAdmin, acciones, onVerMails }: Props) {
  const tags: Tag[] = (lead.tags ?? []).map((t) => ('tag' in t ? t.tag : t))

  return (
    <>
      <EtapaLeadSelector leadId={lead.id} stage={lead.stage} leadName={lead.contact?.name ?? null} />
      {acciones}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <span className="text-xs text-muted-foreground">Asignado a</span>
        <AsignadoSelector leadId={lead.id} assignedTo={lead.assignedTo} nombre={lead.assignedUser?.name} color={lead.assignedUser?.avatarColor} isAdmin={isAdmin} className="text-xs" />
      </div>
      <ArquetipoSelector leadId={lead.id} campos={lead.customFields} />
      <div className="flex items-center justify-between px-4 py-1 border-b border-border">
        <span className="text-xs text-muted-foreground">Bot IA</span>
        <BotToggle leadId={lead.id} botEnabled={lead.botEnabled} />
      </div>
      {(tags.length > 0 || lead.botGrado) && (
        <div className="flex flex-wrap items-center gap-1 px-4 py-2 border-b border-border">
          <GradoBadge grado={lead.botGrado} score={lead.botScore} conTexto />
          {tags.map((tag) => <TagBadge key={tag.id} tag={tag} />)}
        </div>
      )}
      {!lead.isOpen && lead.perdidoAt && (
        <p className="px-4 py-2 border-b border-border bg-rose-50 text-xs text-rose-700 dark:bg-rose-950/20 dark:text-rose-300">
          <span className="font-medium">Perdido:</span> {labelMotivoPerdida(lead.motivoPerdida)}
          {lead.motivoPerdidaDetalle ? `. ${lead.motivoPerdidaDetalle}` : ''}
        </p>
      )}
      <PropuestasList destino={{ tipo: 'lead', id: lead.id }} />
      <LeadDetails key={lead.id} lead={{ ...lead, tags }} />
      <ResumenMails leadId={lead.id} onVer={onVerMails} />
      <HistoriaLead leadId={lead.id} />
    </>
  )
}

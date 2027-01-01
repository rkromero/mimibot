'use client'

import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import type { LeadWithContact, PipelineStage } from '@/types/db'
import { formatFechaInstanteAR } from '@/lib/dates'
import { labelMotivoPerdida } from '@/lib/leads/motivos-perdida'
import { nombreLead } from '@/lib/clientes/nombre'
import EsperaChip from './EsperaChip'
import { montoCorto } from '@/lib/leads/monto-corto'
import ArquetipoBadge from '@/components/shared/ArquetipoBadge'
import AsignadoChip from '@/components/shared/AsignadoChip'

type Props = {
  leads: LeadWithContact[]
  stages: PipelineStage[]
  loading: boolean
  onLeadClick: (id: string) => void
  /** Lista de cerrados: muestra cuándo se cerró y, en los perdidos, por qué */
  cierre?: 'ganado' | 'perdido'
  verMas?: { texto: string; cargando: boolean; onClick: () => void }
  /** Selección múltiple (solo admin): si viene, aparecen las casillas */
  seleccion?: {
    ids: Set<string>
    onToggle: (id: string) => void
    onToggleTodos: (ids: string[]) => void
  }
}

const sourceLabels: Record<string, string> = {
  manual: 'Manual',
  whatsapp: 'WhatsApp',
  landing: 'Landing',
}

const sourceColors: Record<string, string> = {
  manual: 'bg-muted text-muted-foreground',
  whatsapp: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  landing: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
}

function motivoDe(lead: LeadWithContact): string {
  const motivo = labelMotivoPerdida(lead.motivoPerdida)
  return lead.motivoPerdidaDetalle ? `${motivo}: ${lead.motivoPerdidaDetalle}` : motivo
}

const fechaCierre = (lead: LeadWithContact) => (lead.cierreAt ? formatFechaInstanteAR(lead.cierreAt, true) : '—')

export default function LeadList({ leads, stages, loading, onLeadClick, cierre, verMas, seleccion }: Props) {
  if (loading) {
    return (
      <div className="flex-1 p-4 space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 bg-muted/40 rounded-xl animate-pulse" />
        ))}
      </div>
    )
  }

  if (leads.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground py-12">
        No hay leads para mostrar
      </div>
    )
  }

  const visibles = leads.map((l) => l.id)
  const todosTildados = !!seleccion && visibles.length > 0 && visibles.every((id) => seleccion.ids.has(id))
  const algunoTildado = !!seleccion && visibles.some((id) => seleccion.ids.has(id))

  return (
    <div className={cn('flex-1 overflow-auto', seleccion && seleccion.ids.size > 0 && 'pb-24')}>
      {/* Mobile card view */}
      <div className="md:hidden divide-y divide-border">
        {leads.map((lead) => {
          const stage = stages.find((s) => s.id === lead.stageId) ?? lead.stage
          const preview = lead.lastMessage?.body?.slice(0, 60) ?? null
          return (
            <div
              key={lead.id}
              className={cn(
                'flex items-stretch',
                seleccion?.ids.has(lead.id) && 'bg-accent/60',
                lead.unreadCount > 0 && 'border-l-[3px] border-l-primary',
              )}
            >
            {seleccion && (
              <label className="flex items-start pl-4 pt-4 pr-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seleccion.ids.has(lead.id)}
                  onChange={() => seleccion.onToggle(lead.id)}
                  className="w-5 h-5 accent-primary"
                  aria-label="Seleccionar lead"
                />
              </label>
            )}
            <button
              onClick={() => onLeadClick(lead.id)}
              className="flex-1 min-w-0 flex items-start gap-3 px-4 py-4 text-left active:bg-accent/60 transition-colors"
            >
              {/* Stage color dot */}
              <span
                className="mt-1.5 w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: stage?.color ?? '#94a3b8' }}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className={cn(
                    'text-base truncate',
                    lead.unreadCount > 0 ? 'font-semibold text-foreground' : 'font-medium text-foreground',
                  )}>
                    {nombreLead(lead.contact.name, lead.empresa).principal}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {lead.unreadCount > 0 && (
                      <span className="text-[11.5px] font-bold text-primary-foreground bg-primary rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center tabular-nums">
                        {lead.unreadCount}
                      </span>
                    )}
                    {!!lead.montoPropuesta && (
                      <span className="text-sm font-semibold text-foreground tabular-nums">{montoCorto(lead.montoPropuesta)}</span>
                    )}
                  </div>
                </div>
                {nombreLead(lead.contact.name, lead.empresa).secundario && (
                  <p className="text-xs text-muted-foreground truncate">
                    {nombreLead(lead.contact.name, lead.empresa).secundario}
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-0.5">
                  {cierre ? `${cierre === 'ganado' ? 'Ganado' : 'Perdido'} el ${fechaCierre(lead)}` : stage?.name ?? '—'}
                </p>
                {cierre === 'perdido' && <p className="text-xs text-foreground mt-0.5 line-clamp-2">{motivoDe(lead)}</p>}
                <div className="flex flex-wrap items-center gap-1 mt-1 empty:hidden">
                  {!lead.vistoAt && <span className="rounded px-1.5 py-0.5 text-xs font-semibold bg-emerald-600 text-white">Nuevo</span>}
                  <EsperaChip lead={lead} />
                </div>
                {preview && (
                  <p className="text-xs text-muted-foreground mt-1 truncate">{preview}</p>
                )}
                <AsignadoChip nombre={lead.assignedUser?.name} color={lead.assignedUser?.avatarColor} className="mt-1.5" />
              </div>
            </button>
            </div>
          )
        })}
      </div>

      {/* Desktop table view */}
      <table className="hidden md:table w-full text-sm">
        <thead className="sticky top-0 bg-background z-10 border-b border-border">
          <tr>
            {seleccion && (
              <th className="w-10 py-2.5 pl-3">
                <input
                  type="checkbox"
                  checked={todosTildados}
                  ref={(el) => { if (el) el.indeterminate = algunoTildado && !todosTildados }}
                  onChange={() => seleccion.onToggleTodos(visibles)}
                  className="w-4 h-4 accent-primary cursor-pointer"
                  aria-label="Seleccionar todos"
                  title="Seleccionar todos"
                />
              </th>
            )}
            <th className="text-left py-2.5 px-3 font-medium text-muted-foreground">Nombre</th>
            <th className="text-left py-2.5 px-3 font-medium text-muted-foreground hidden sm:table-cell">Teléfono</th>
            <th className="text-left py-2.5 px-3 font-medium text-muted-foreground">{cierre === 'perdido' ? 'Motivo' : 'Etapa'}</th>
            <th className="text-left py-2.5 px-3 font-medium text-muted-foreground hidden md:table-cell">Agente</th>
            <th className="text-left py-2.5 px-3 font-medium text-muted-foreground hidden lg:table-cell">Fuente</th>
            <th className="text-right py-2.5 px-3 font-medium text-muted-foreground">Propuesta</th>
            <th className="text-left py-2.5 px-3 font-medium text-muted-foreground hidden lg:table-cell">Ingreso</th>
            {cierre && (
              <th className="text-left py-2.5 px-3 font-medium text-muted-foreground">{cierre === 'ganado' ? 'Ganado el' : 'Perdido el'}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => {
            const stage = stages.find((s) => s.id === lead.stageId)
            return (
              <tr
                key={lead.id}
                onClick={() => onLeadClick(lead.id)}
                className={cn(
                  'border-b border-border last:border-0 hover:bg-muted/40 cursor-pointer transition-colors',
                  seleccion?.ids.has(lead.id) && 'bg-accent/60',
                )}
              >
                {seleccion && (
                  <td className="py-2.5 pl-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={seleccion.ids.has(lead.id)}
                      onChange={() => seleccion.onToggle(lead.id)}
                      className="w-4 h-4 accent-primary cursor-pointer"
                      aria-label="Seleccionar lead"
                    />
                  </td>
                )}
                <td className="py-2.5 px-3 font-medium text-foreground">
                  {nombreLead(lead.contact.name, lead.empresa).principal}
                  {nombreLead(lead.contact.name, lead.empresa).secundario && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {nombreLead(lead.contact.name, lead.empresa).secundario}
                    </span>
                  )}
                  <span className="block font-normal"><ArquetipoBadge campos={lead.customFields} className="mt-1" /></span>
                </td>
                <td className="py-2.5 px-3 text-muted-foreground hidden sm:table-cell">
                  {lead.contact.phone ?? '—'}
                </td>
                <td className="py-2.5 px-3">
                  {cierre === 'perdido' ? (
                    <span className="block max-w-xs text-xs text-foreground line-clamp-2">{motivoDe(lead)}</span>
                  ) : (
                  <span className="flex items-center gap-1.5">
                    {stage && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: stage.color ?? '#94a3b8' }}
                      />
                    )}
                    <span className="text-muted-foreground text-xs">{stage?.name ?? '—'}</span>
                    <EsperaChip lead={lead} className="ml-1 whitespace-nowrap" />
                  </span>
                  )}
                </td>
                <td className="py-2.5 px-3 hidden md:table-cell">
                  <AsignadoChip nombre={lead.assignedUser?.name} color={lead.assignedUser?.avatarColor} className="text-xs" />
                </td>
                <td className="py-2.5 px-3 hidden lg:table-cell">
                  <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', sourceColors[lead.source] ?? sourceColors['manual'])}>
                    {sourceLabels[lead.source] ?? lead.source}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-medium text-foreground tabular-nums whitespace-nowrap">
                  {lead.montoPropuesta ? montoCorto(lead.montoPropuesta) : ''}
                </td>
                <td className="py-2.5 px-3 text-muted-foreground text-xs hidden lg:table-cell">
                  {lead.createdAt ? format(new Date(lead.createdAt), 'dd/MM/yy') : '—'}
                </td>
                {cierre && <td className="py-2.5 px-3 text-foreground text-xs tabular-nums whitespace-nowrap">{fechaCierre(lead)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>

      {verMas && (
        <div className="p-3 text-center">
          <button
            type="button"
            onClick={verMas.onClick}
            disabled={verMas.cargando}
            className="min-h-[44px] md:min-h-0 px-4 py-2 text-sm rounded-md border border-border text-foreground hover:bg-accent transition-colors disabled:opacity-50"
          >
            {verMas.cargando ? 'Cargando...' : `${verMas.texto}. Ver más`}
          </button>
        </div>
      )}
    </div>
  )
}

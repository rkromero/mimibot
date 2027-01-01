'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
} from '@dnd-kit/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import KanbanColumn from './KanbanColumn'
import LeadCard from './LeadCard'
import LeadList from './LeadList'
import { useListado, useTotales } from './useLeads'
import { claveColumna, claveTotales, refrescarLead, refrescarPipeline, reubicarLead, TODAS, type PaginasLeads } from '@/lib/leads/cache'
import type { TotalesEtapas } from '@/lib/leads/listado'
import { montoCorto } from '@/lib/leads/monto-corto'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'
import { useToast } from '@/components/shared/ToastProvider'
import AsignarLeadsBar from './AsignarLeadsBar'
import PipelineFilters from './PipelineFilters'
import CreateLeadModal from './CreateLeadModal'
import BulkImportModal from './BulkImportModal'
import MotivoPerdidaModal from './MotivoPerdidaModal'
import type { MotivoPerdida } from '@/lib/leads/motivos-perdida'
import LeadPanel from '@/components/lead/LeadPanel'
import type { PipelineStage, LeadWithContact } from '@/types/db'
import type { Session } from 'next-auth'
import { cn } from '@/lib/utils'
import { useEsMobile } from '@/lib/ui/use-es-mobile'
import type { LeadFilters } from '@/lib/validations/lead'
import { Plus, LayoutGrid, List, Upload } from 'lucide-react'
import ChipFilter from '@/components/shared/ChipFilter'

type Props = {
  stages: PipelineStage[]
  user: Session['user']
}

export default function KanbanBoard({ stages, user }: Props) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null)
  const [activeLead, setActiveLead] = useState<LeadWithContact | null>(null)
  const [overStageId, setOverStageId] = useState<string | null>(null)
  // Lead soltado en "Cerrado Perdido" esperando que el usuario indique el motivo
  const [pendienteMotivo, setPendienteMotivo] = useState<{ leadId: string; stageId: string; leadName: string } | null>(null)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [showImport, setShowImport] = useState(false)
  // Mientras nadie elija: lista en el celular y tablero en la compu. En el primer
  // render todavía no se sabe el ancho (null) y no se pinta ni se pide ninguna.
  const esMobile = useEsMobile()
  const [vistaElegida, setView] = useState<'board' | 'list' | null>(null)
  const view = vistaElegida ?? (esMobile === null ? null : esMobile ? 'list' : 'board')
  // /pipeline?recordatorio=hoy (accesos guardados) abre
  // el tablero ya filtrado por "Para llamar hoy"; ?muestra=sin_avisar por
  // "Muestras sin avisar"
  const searchParams = useSearchParams()
  // ?lead=<id> (desde los buscadores) abre la ficha de ese lead
  const leadEnUrl = searchParams.get('lead')
  useEffect(() => {
    if (leadEnUrl) setSelectedLeadId(leadEnUrl)
  }, [leadEnUrl])
  const [filters, setFilters] = useState<LeadFilters>(() => ({
    ...(searchParams.get('recordatorio') === 'hoy' ? { recordatorio: 'hoy' as const } : {}),
    ...(searchParams.get('muestra') === 'sin_avisar' ? { muestra: 'sin_avisar' as const } : {}),
  }))
  // Vista de lista: filtro por etapa (chips arriba del listado), en celular y escritorio
  const [listStageId, setListStageId] = useState<string>(TODAS)
  const canImport = user.role === 'admin' || user.role === 'gerente'
  // Selección múltiple en la vista de lista para reasignar en bloque (solo admin)
  const canAsignarMasivo = user.role === 'admin'
  const [seleccionados, setSeleccionados] = useState<Set<string>>(() => new Set())
  const toggleSeleccion = useCallback((id: string) => {
    setSeleccionados((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const toggleTodos = useCallback((ids: string[]) => {
    setSeleccionados((prev) => {
      const todos = ids.length > 0 && ids.every((id) => prev.has(id))
      const next = new Set(prev)
      for (const id of ids) {
        if (todos) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }, [])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  )

  const collisionDetection: CollisionDetection = useCallback((args) => {
    const pointer = pointerWithin(args)
    return pointer.length > 0 ? pointer : rectIntersection(args)
  }, [])

  const totales = useTotales(filters)
  const totalDe = (id: string) => (totales ? totales[id] ?? { total: 0, monto: 0 } : undefined)
  const abiertas = stages.filter((s) => !s.isTerminal)
  const abiertos = abiertas.reduce((n, s) => n + (totalDe(s.id)?.total ?? 0), 0)
  const enPropuestas = abiertas.reduce((n, s) => n + (totalDe(s.id)?.monto ?? 0), 0)

  const listado = useListado(listStageId, filters, view === 'list')
  const leadsListado = listado.data?.pages.flatMap((p) => p.data) ?? []
  const etapaCerrada = stages.find((s) => s.id === listStageId && s.isTerminal) ?? null
  const totalListado = listStageId === TODAS ? abiertos : totalDe(listStageId)?.total ?? leadsListado.length

  const moveMutation = useMutation({
    mutationFn: async ({ leadId, stageId, motivoPerdida, motivoPerdidaDetalle }: {
      leadId: string
      stageId: string
      motivoPerdida?: MotivoPerdida
      motivoPerdidaDetalle?: string | null
    }) => {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stageId, ...(motivoPerdida ? { motivoPerdida, motivoPerdidaDetalle } : {}) }),
      })
      if (!res.ok) throw new Error('Error al mover lead')
    },
    onSuccess: (_data, variables) => {
      refrescarLead(queryClient, variables.leadId)
      // Si el lead se movió a una columna terminal, refrescar el contador del mes
      const targetStage = stages.find((s) => s.id === variables.stageId)
      if (targetStage?.isTerminal) {
        void queryClient.invalidateQueries({ queryKey: ['pipeline-stats'] })
      }
    },
    onError: () => {
      // No se pudo mover: volver a lo que dice el servidor
      toast.error('No se pudo mover el lead. Probá de nuevo.')
      refrescarPipeline(queryClient)
    },
  })

  // Con cada novedad se vuelve a traer solo el lead que cambió
  const onEvento = useCallback((ev: Record<string, unknown>) => {
    if (typeof ev.leadId === 'string' && ev.type !== 'message_status') refrescarLead(queryClient, ev.leadId)
  }, [queryClient])
  useCrmEvents(true, onEvento)

  // Presence heartbeat
  useEffect(() => {
    const ping = () => void fetch('/api/users/me/heartbeat', { method: 'PUT' })
    ping()
    const interval = setInterval(ping, 30_000)
    return () => clearInterval(interval)
  }, [])

  // Find a lead across all column caches
  function findLeadInCache(leadId: string): { lead: LeadWithContact; stageId: string } | null {
    for (const stage of stages) {
      const colData = queryClient.getQueryData<PaginasLeads>(claveColumna(stage.id, filters))
      const lead = colData?.pages.flatMap((p) => p.data).find((l) => l.id === leadId)
      if (lead) return { lead, stageId: stage.id }
    }
    return null
  }

  function handleDragStart(event: DragStartEvent) {
    const leadId = event.active.id as string
    setActiveLeadId(leadId)
    const found = findLeadInCache(leadId)
    if (found) setActiveLead(found.lead)
  }

  function handleDragOver(event: DragOverEvent) {
    const { over } = event
    if (!over) { setOverStageId(null); return }
    const data = over.data.current as { stageId?: string } | undefined
    setOverStageId(data?.stageId ?? null)
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveLeadId(null)
    setActiveLead(null)
    setOverStageId(null)
    const { active, over } = event
    if (!over) return

    const leadId = active.id as string
    const data = over.data.current as { stageId?: string } | undefined
    const targetStageId = data?.stageId ?? null
    if (!targetStageId) return

    const found = findLeadInCache(leadId)
    if (!found || found.stageId === targetStageId) return

    const movedLead = {
      ...found.lead,
      stageId: targetStageId,
      updatedAt: new Date(),
      stage: stages.find((s) => s.id === targetStageId) ?? found.lead.stage,
    }

    // Se mueve en pantalla al soltar, sin esperar al servidor
    const monto = found.lead.montoPropuesta ?? 0
    const destinoTerminal = movedLead.stage.isTerminal
    queryClient.setQueryData<PaginasLeads>(claveColumna(found.stageId, filters), (v) => v && reubicarLead(v, leadId, null))
    queryClient.setQueryData<PaginasLeads>(claveColumna(targetStageId, filters), (v) => v && reubicarLead(v, leadId, movedLead))
    queryClient.setQueryData<TotalesEtapas>(claveTotales(filters), (v) => {
      if (!v) return v
      const origen = v[found.stageId] ?? { total: 1, monto }
      const destino = v[targetStageId] ?? { total: 0, monto: 0 }
      return {
        ...v,
        [found.stageId]: { total: origen.total - 1, monto: origen.monto - monto },
        [targetStageId]: { total: destino.total + 1, monto: destino.monto + (destinoTerminal ? 0 : monto) },
      }
    })

    // A "Cerrado Perdido" no se mueve sin motivo: se pide antes de confirmar
    const targetStage = stages.find((s) => s.id === targetStageId)
    if (targetStage?.isTerminal && !targetStage.isWon) {
      setPendienteMotivo({ leadId, stageId: targetStageId, leadName: found.lead.contact.name })
      return
    }

    moveMutation.mutate({ leadId, stageId: targetStageId })
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 border-b border-border">
        <h1 className="text-base font-semibold">Pipeline</h1>
        {totales && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {abiertos} abiertos{enPropuestas > 0 && <>, <span className="font-semibold text-foreground">{montoCorto(enPropuestas)}</span> en propuestas</>}
          </p>
        )}
        <div className="flex items-center gap-2 ml-auto">
          <div role="group" aria-label="Vista" className="flex items-center rounded-md border border-border overflow-hidden">
            {([['board', 'Tablero', LayoutGrid], ['list', 'Listado', List]] as const).map(([clave, label, Icono]) => (
              <button
                key={clave}
                type="button"
                onClick={() => setView(clave)}
                title={label}
                aria-label={label}
                aria-pressed={view === clave}
                className={cn(
                  'flex h-11 w-11 md:h-8 md:w-8 items-center justify-center transition-colors',
                  view === clave ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <Icono size={15} />
              </button>
            ))}
          </div>
          {canImport && (
            <button
              type="button"
              onClick={() => setShowImport(true)}
              className="hidden md:flex items-center gap-1.5 px-3 h-8 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors"
              title="Importar CSV"
            >
              <Upload size={14} />
              Importar
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 px-3 h-11 md:h-8 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus size={15} />
            Nuevo lead
          </button>
        </div>
      </div>
      <PipelineFilters user={user} filters={filters} onChange={setFilters} />

      {view === null ? <div className="flex-1" /> : view === 'list' ? (
        <>
          <div className="px-4 py-2 border-b border-border">
            <ChipFilter
              compactDesktop
              options={[
                { key: TODAS, label: 'Abiertos', count: abiertos },
                ...stages.map((s) => ({ key: s.id, label: s.name, count: totalDe(s.id)?.total ?? 0 })),
              ]}
              value={listStageId}
              onChange={setListStageId}
            />
          </div>
          <LeadList
            leads={leadsListado}
            stages={stages}
            loading={listado.isLoading}
            onLeadClick={setSelectedLeadId}
            cierre={etapaCerrada ? (etapaCerrada.isWon ? 'ganado' : 'perdido') : undefined}
            verMas={listado.hasNextPage
              ? { texto: `Mostrando ${leadsListado.length} de ${totalListado}`, cargando: listado.isFetchingNextPage, onClick: () => void listado.fetchNextPage() }
              : undefined}
            seleccion={canAsignarMasivo && !etapaCerrada
              ? { ids: seleccionados, onToggle: toggleSeleccion, onToggleTodos: toggleTodos }
              : undefined}
          />
          {canAsignarMasivo && (
            <AsignarLeadsBar
              seleccionados={[...seleccionados]}
              onLimpiar={() => setSeleccionados(new Set())}
            />
          )}
        </>
      ) : (
        <div className="flex flex-1 overflow-x-auto overflow-y-hidden gap-0 border-t border-border">
          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
          >
            {stages.map((stage) => (
              <KanbanColumn
                key={stage.id}
                stage={stage}
                filters={filters}
                onLeadClick={setSelectedLeadId}
                isTargetColumn={overStageId === stage.id}
                totales={totalDe(stage.id)}
              />
            ))}
            <DragOverlay dropAnimation={{ duration: 120, easing: 'ease' }}>
              {activeLead && <LeadCard lead={activeLead} isDragging />}
            </DragOverlay>
          </DndContext>
        </div>
      )}

      {selectedLeadId && (
        <LeadPanel leadId={selectedLeadId} onClose={() => setSelectedLeadId(null)} user={user} />
      )}

      {showCreate && (
        <CreateLeadModal stages={stages} onClose={() => setShowCreate(false)} />
      )}

      {pendienteMotivo && (
        <MotivoPerdidaModal
          leadName={pendienteMotivo.leadName}
          onConfirm={(motivo, detalle) => {
            moveMutation.mutate({ ...pendienteMotivo, motivoPerdida: motivo, motivoPerdidaDetalle: detalle })
            setPendienteMotivo(null)
          }}
          onCancel={() => {
            setPendienteMotivo(null)
            // Deshacer el movimiento
            refrescarPipeline(queryClient)
          }}
        />
      )}

      {showImport && (
        <BulkImportModal
          stages={stages}
          userRole={user.role}
          onClose={() => setShowImport(false)}
        />
      )}
    </div>
  )
}

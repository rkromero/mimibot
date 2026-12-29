'use client'

import { useState, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bot, MessageSquare } from 'lucide-react'
import { cn, relativeTime } from '@/lib/utils'
import Avatar from '@/components/shared/Avatar'
import AsignadoChip from '@/components/shared/AsignadoChip'
import AsignadoSelector from '@/components/shared/AsignadoSelector'
import RecordatorioChip from '@/components/shared/RecordatorioChip'
import LeadPanel from '@/components/lead/LeadPanel'
import QuickReplies from '@/components/chat/QuickReplies'
import type { Session } from 'next-auth'
import { esRolVentas } from '@/lib/authz/roles'
import { emitirInsertarTexto } from '@/lib/inbox/composer-events'
import { escucharAbrirConversacion, setConversacionActiva } from '@/lib/inbox/conversacion-activa'
import { nombreLead } from '@/lib/clientes/nombre'

type Filter = 'mine' | 'unassigned' | 'all'

type InboxItem = {
  conversationId: string
  tipo: 'cliente' | 'lead'
  leadId: string | null
  clienteId: string | null
  nombre: string
  /** Empresa / marca del lead o del cliente */
  empresa: string | null
  contactPhone: string | null
  unreadCount: number
  lastMessageAt: string | null
  lastMessageBody: string | null
  lastMessageType: string | null
  assignedUserName: string | null
  assignedUserColor: string | null
  assignedUserId: string | null
  botEnabled: boolean | null
  /** Recordatorio de llamada del lead abierto (YYYY-MM-DD) */
  recordatorioAt: string | null
  recordatorioNota: string | null
}

type Props = { user: Session['user'] }

export default function InboxView({ user }: Props) {
  const queryClient = useQueryClient()
  const searchParams = useSearchParams()
  const initConvId = searchParams.get('conversation')
  const initLeadId = searchParams.get('lead') // backwards compat
  // Viene de la ficha del cliente ("WhatsApp"): identifica la conversación
  // aunque todavía no tenga mensajes y no figure en el listado.
  const initClienteId = searchParams.get('cliente')

  const isRestrictedRole = esRolVentas(user.role)

  const [selectedConvId, setSelectedConvId] = useState<string | null>(initConvId)
  // Admin y gerente entran en "Todos" (ven todo el inbox de una); ventas solo tiene "Míos".
  const [filter, setFilter] = useState<Filter>(isRestrictedRole ? 'mine' : 'all')
  const [mobileView, setMobileView] = useState<'list' | 'conversation'>(
    initConvId ?? initLeadId ? 'conversation' : 'list',
  )
  const [qrOpen, setQrOpen] = useState(false)
  // Filtro "No leídos": se combina con la pestaña activa
  const [soloNoLeidos, setSoloNoLeidos] = useState(false)

  const fetchFilter = async (f: Filter): Promise<InboxItem[]> => {
    // Sin paginación en la lista: se pide el máximo que admite el API (200).
    const res = await fetch(`/api/inbox?filter=${f}&limit=200`)
    if (!res.ok) throw new Error('Error al cargar inbox')
    const json = await res.json() as { data: InboxItem[] }
    return json.data
  }

  const { data: mineData = [], isLoading: loadingMine } = useQuery({
    queryKey: ['inbox', 'mine'],
    queryFn: () => fetchFilter('mine'),
    refetchOnWindowFocus: false,
    staleTime: 15_000,
  })
  const { data: unassignedData = [], isLoading: loadingUnassigned } = useQuery({
    queryKey: ['inbox', 'unassigned'],
    queryFn: () => fetchFilter('unassigned'),
    refetchOnWindowFocus: false,
    staleTime: 15_000,
    enabled: !isRestrictedRole,
  })
  const { data: allData = [], isLoading: loadingAll } = useQuery({
    queryKey: ['inbox', 'all'],
    queryFn: () => fetchFilter('all'),
    refetchOnWindowFocus: false,
    staleTime: 15_000,
    enabled: !isRestrictedRole,
  })

  const dataMap: Record<Filter, InboxItem[]> = { mine: mineData, unassigned: unassignedData, all: allData }
  const items = dataMap[filter]
  const isLoading = loadingMine || loadingUnassigned || loadingAll
  const counts: Record<Filter, number> = { mine: mineData.length, unassigned: unassignedData.length, all: allData.length }

  // Backwards compat: ?lead= → find the conversation in the list once loaded
  useEffect(() => {
    if (initLeadId && !initConvId && !selectedConvId) {
      const all = [...mineData, ...unassignedData, ...allData]
      const match = all.find((i) => i.leadId === initLeadId)
      if (match) setSelectedConvId(match.conversationId)
    }
  }, [mineData, unassignedData, allData, initLeadId, initConvId, selectedConvId])

  // SSE para actualizar inbox en tiempo real
  useEffect(() => {
    const es = new EventSource('/api/realtime/stream')
    es.onmessage = (e) => {
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      // El panel del lead (bot ON/OFF, etapa, muestra) también cambia por
      // automatismos del servidor: refrescar el lead del evento.
      try {
        const ev = JSON.parse(e.data as string) as { leadId?: string | null }
        if (ev.leadId) void queryClient.invalidateQueries({ queryKey: ['lead', ev.leadId] })
      } catch { /* evento sin JSON */ }
    }
    return () => es.close()
  }, [queryClient])

  // Llegó por una notificación (push, tarjeta o campanita) estando ya en el
  // inbox: la URL cambia sin remontar el componente, hay que seguirla. El
  // evento cubre el caso en que la URL no cambia (misma conversación).
  useEffect(() => {
    if (initConvId) {
      setSelectedConvId(initConvId)
      setMobileView('conversation')
    }
  }, [initConvId])
  useEffect(() => escucharAbrirConversacion((id) => {
    setSelectedConvId(id)
    setMobileView('conversation')
  }), [])

  // Publica qué conversación se está viendo, para que las notificaciones no
  // avisen lo que ya está en pantalla y se cierren las del celular.
  useEffect(() => {
    setConversacionActiva(mobileView === 'conversation' || window.innerWidth >= 768 ? selectedConvId : null)
    return () => setConversacionActiva(null)
  }, [selectedConvId, mobileView])

  const allLoadedItems = [...mineData, ...unassignedData, ...allData]
  const selectedItem = selectedConvId
    ? (allLoadedItems.find((i) => i.conversationId === selectedConvId) ?? null)
    : null

  // Conversación abierta desde la ficha del cliente que aún no tiene mensajes:
  // no está en el listado, así que el panel se arma en modo cliente con lo que
  // vino en la URL (LeadPanel carga el resto desde /api/clientes/:id).
  const esConvInicialDeCliente = !selectedItem && !!initClienteId && selectedConvId === initConvId
  const panelTipo: 'cliente' | 'lead' = selectedItem?.tipo ?? (esConvInicialDeCliente ? 'cliente' : 'lead')
  const panelClienteId = selectedItem?.clienteId ?? (esConvInicialDeCliente ? initClienteId : null)

  // Nombre para el encabezado y las respuestas rápidas cuando la conversación
  // no está en el listado. Misma key que LeadPanel: una sola consulta.
  const { data: clienteInicial } = useQuery<{ nombre: string; apellido: string | null; empresa: string | null }>({
    queryKey: ['cliente-detail', panelClienteId],
    queryFn: async () => {
      const res = await fetch(`/api/clientes/${panelClienteId}`)
      if (!res.ok) throw new Error('Error al cargar cliente')
      const json = await res.json() as { data: { nombre: string; apellido: string | null; empresa: string | null } }
      return json.data
    },
    enabled: esConvInicialDeCliente && !!panelClienteId,
    retry: false,
  })
  const panelNombre = selectedItem?.nombre
    ?? (clienteInicial ? [clienteInicial.nombre, clienteInicial.apellido].filter(Boolean).join(' ') : undefined)
  const panelEmpresa = selectedItem?.empresa ?? clienteInicial?.empresa ?? null
  const panelEncabezado = nombreLead(panelNombre ?? null, panelEmpresa)

  const totalUnread = items.reduce((sum, i) => sum + (i.unreadCount ?? 0), 0)
  const cantNoLeidos = items.filter((i) => i.unreadCount > 0).length
  // La conversación abierta se mantiene en la lista aunque se marque leída
  // al abrirla (si no, desaparecería del filtro mientras la estás viendo).
  const visibleItems = soloNoLeidos
    ? items.filter((i) => i.unreadCount > 0 || i.conversationId === selectedConvId)
    : items
  const formatCount = (n: number) => (n > 99 ? '99+' : String(n))

  function handleCloseConversation() {
    setSelectedConvId(null)
    setMobileView('list')
  }

  return (
    <div className="flex h-full">
      {/* Mobile conversation fullscreen */}
      {mobileView === 'conversation' && selectedConvId && (
        <div className="flex flex-col w-full h-full md:hidden pb-[calc(4rem+max(1rem,env(safe-area-inset-bottom)))]">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card shrink-0">
            <button
              onClick={handleCloseConversation}
              className="p-2 -ml-2 text-muted-foreground min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Volver"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-foreground truncate">
                {panelEncabezado.principal || '...'}
              </p>
              {panelEncabezado.secundario && (
                <p className="text-xs text-muted-foreground truncate">{panelEncabezado.secundario}</p>
              )}
              {selectedItem && (
                <AsignadoSelector
                  leadId={selectedItem.tipo === 'lead' ? selectedItem.leadId : null}
                  assignedTo={selectedItem.assignedUserId}
                  nombre={selectedItem.assignedUserName}
                  color={selectedItem.assignedUserColor}
                  isAdmin={user.role === 'admin'}
                  className="mt-0.5"
                />
              )}
            </div>
            {selectedItem?.tipo === 'lead' && selectedItem.leadId && (
              <BotToggle
                key={selectedItem.leadId}
                leadId={selectedItem.leadId}
                botEnabled={selectedItem.botEnabled ?? false}
              />
            )}
            <button
              onClick={() => setQrOpen(true)}
              className="p-2 text-muted-foreground min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Respuestas rápidas"
            >
              <MessageSquare size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex-1 min-h-0 overflow-hidden">
              <LeadPanel
                conversationId={selectedConvId}
                tipo={panelTipo}
                leadId={selectedItem?.leadId}
                clienteId={panelClienteId}
                nombre={panelNombre}
                empresa={panelEmpresa}
                contactPhone={selectedItem?.contactPhone}
                onClose={handleCloseConversation}
                user={user}
                mobileMode
              />
            </div>
            <div className="shrink-0" style={{ height: 'calc(3.5rem + env(safe-area-inset-bottom, 0px))' }} aria-hidden="true" />
          </div>
        </div>
      )}

      {/* Lista de conversaciones */}
      <div
        className={cn(
          'flex flex-col border-r border-border',
          'w-full md:w-80 md:shrink-0',
          mobileView === 'conversation' ? 'hidden md:flex' : 'flex',
        )}
      >
        <div className="px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 mb-2">
            <h1 className="text-md font-semibold">Inbox</h1>
            {totalUnread > 0 && (
              <span className="text-xs font-medium text-primary-foreground bg-primary rounded-full px-1.5 py-0.5 min-w-[18px] text-center tabular-nums">
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
            <button
              onClick={() => setSoloNoLeidos((v) => !v)}
              aria-pressed={soloNoLeidos}
              className={cn(
                'ml-auto flex items-center gap-1 px-2.5 py-1 text-xs rounded-full border transition-colors duration-100',
                'min-h-[32px] md:min-h-0',
                soloNoLeidos
                  ? 'border-primary bg-primary text-primary-foreground font-medium'
                  : 'border-border text-muted-foreground hover:text-foreground hover:bg-accent/50',
              )}
            >
              No leídos
              {cantNoLeidos > 0 && <span className="tabular-nums">({formatCount(cantNoLeidos)})</span>}
            </button>
          </div>
          <div className="flex gap-1">
            {([
              { key: 'mine' as Filter, label: 'Mis conversaciones' },
              { key: 'unassigned' as Filter, label: 'Sin asignar' },
              { key: 'all' as Filter, label: 'Todos' },
            ] as const).filter(({ key }) => isRestrictedRole ? key === 'mine' : true).map(({ key, label }) => {
              const isActive = filter === key
              return (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 text-xs rounded-md transition-colors duration-100',
                    isActive
                      ? 'bg-accent text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent/50',
                  )}
                >
                  {label}
                  <span
                    className={cn(
                      'ml-0.5 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-xs font-medium tabular-nums',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {formatCount(counts[key])}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Conversaciones */}
        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              Cargando...
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 gap-1">
              <p className="text-sm text-muted-foreground">
                {soloNoLeidos ? 'No hay conversaciones sin leer.' : 'No hay conversaciones.'}
              </p>
            </div>
          ) : (
            visibleItems.map((item) => (
              // role="button" sobre un <div> (no <button>) porque adentro hay
              // <div>/<p>: anidar bloques dentro de <button> es HTML inválido y
              // rompe la hidratación (React #418).
              <div
                key={item.conversationId}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setSelectedConvId(item.conversationId)
                  setMobileView('conversation')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedConvId(item.conversationId)
                    setMobileView('conversation')
                  }
                }}
                className={cn(
                  'w-full flex items-start gap-3 px-4 py-3 text-left border-b border-border cursor-pointer',
                  'hover:bg-accent/50 transition-colors duration-100',
                  'min-h-[72px]',
                  selectedConvId === item.conversationId && 'bg-accent',
                  item.unreadCount > 0 && 'border-l-2 border-l-primary',
                )}
              >
                <Avatar
                  name={nombreLead(item.nombre, item.empresa).principal}
                  color={item.assignedUserColor ?? '#6b7280'}
                  size="md"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className={cn(
                        'text-sm truncate',
                        item.unreadCount > 0 ? 'font-semibold text-foreground' : 'font-medium text-foreground',
                      )}>
                        {nombreLead(item.nombre, item.empresa).principal}
                      </span>
                      <span className={cn(
                        'shrink-0 text-[11.5px] font-medium px-1.5 py-0.5 rounded-full',
                        item.tipo === 'cliente'
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
                      )}>
                        {item.tipo === 'cliente' ? 'Cliente' : 'Lead'}
                      </span>
                      {item.recordatorioAt && (
                        <RecordatorioChip fecha={item.recordatorioAt} nota={item.recordatorioNota} className="shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.unreadCount > 0 && (
                        <span className="text-xs font-medium text-primary-foreground bg-primary rounded-full px-1.5 min-w-[18px] text-center tabular-nums">
                          {item.unreadCount}
                        </span>
                      )}
                      {item.lastMessageAt && (
                        <span className="text-xs text-muted-foreground">
                          {relativeTime(item.lastMessageAt)}
                        </span>
                      )}
                    </div>
                  </div>
                  {nombreLead(item.nombre, item.empresa).secundario && (
                    <p className="text-xs text-muted-foreground truncate">
                      {nombreLead(item.nombre, item.empresa).secundario}
                    </p>
                  )}
                  <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                    <p className="text-xs text-muted-foreground truncate flex-1 min-w-0">
                      {previewMessage(item)}
                    </p>
                    <AsignadoChip nombre={item.assignedUserName} color={item.assignedUserColor} />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Panel de conversación — desktop */}
      <div className="hidden md:flex flex-1 min-w-0">
        {selectedConvId ? (
          <LeadPanel
            conversationId={selectedConvId}
            tipo={panelTipo}
            leadId={selectedItem?.leadId}
            clienteId={panelClienteId}
            nombre={panelNombre}
            empresa={panelEmpresa}
            contactPhone={selectedItem?.contactPhone}
            onClose={() => setSelectedConvId(null)}
            user={user}
            embedded={true}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            Seleccioná una conversación.
          </div>
        )}
      </div>

      <QuickReplies
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onSelect={(text) => {
          // Se inserta en el cuadro de texto del chat abierto (ChatComposer).
          if (selectedConvId) emitirInsertarTexto({ conversationId: selectedConvId, text })
          setQrOpen(false)
        }}
        variables={{ nombre: panelNombre, empresa: panelEmpresa }}
      />
    </div>
  )
}

function BotToggle({ leadId, botEnabled }: { leadId: string; botEnabled: boolean }) {
  const queryClient = useQueryClient()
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
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      void queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
    }
  }

  return (
    <button
      onClick={toggle}
      className={cn(
        'flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors min-h-[44px]',
        localEnabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
      )}
    >
      <Bot size={14} />
      {localEnabled ? 'Bot ON' : 'Bot OFF'}
    </button>
  )
}

function previewMessage(item: InboxItem): string {
  if (!item.lastMessageBody && !item.lastMessageType) return 'Sin mensajes'
  const type = item.lastMessageType
  if (type === 'image') return 'Imagen'
  if (type === 'audio') return 'Audio'
  if (type === 'video') return 'Video'
  if (type === 'document') return 'Documento'
  return item.lastMessageBody?.slice(0, 60) ?? ''
}

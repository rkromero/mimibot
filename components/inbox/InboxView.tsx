'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, MessageSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import AsignadoSelector from '@/components/shared/AsignadoSelector'
import LeadPanel from '@/components/lead/LeadPanel'
import QuickReplies from '@/components/chat/QuickReplies'
import BotToggle from './BotToggle'
import ListaConversaciones from './ListaConversaciones'
import {
  CLAVE_CONTEOS, claveLista, claveSuelta, itemsDe, paramsDeFiltro, refrescarConversacion, traerInbox,
  type FiltroInbox, type PaginaInbox, type PestanaInbox,
} from '@/lib/inbox/cache'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'
import { useDemorado } from '@/lib/ui/use-demorado'
import type { Session } from 'next-auth'
import { esRolVentas } from '@/lib/authz/roles'
import { emitirInsertarTexto } from '@/lib/inbox/composer-events'
import { escucharAbrirConversacion, setConversacionActiva } from '@/lib/inbox/conversacion-activa'
import { nombreLead } from '@/lib/clientes/nombre'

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
  const [filter, setFilter] = useState<PestanaInbox>(isRestrictedRole ? 'mine' : 'all')
  const [mobileView, setMobileView] = useState<'list' | 'conversation'>(
    initConvId ?? initLeadId ? 'conversation' : 'list',
  )
  const [qrOpen, setQrOpen] = useState(false)
  // Filtro "No leídos": se combina con la pestaña activa
  const [soloNoLeidos, setSoloNoLeidos] = useState(false)
  const [texto, setTexto] = useState('')

  const buscado = useDemorado(texto.trim())
  const filtro: FiltroInbox = { filter, search: buscado, sinLeer: soloNoLeidos }

  const lista = useInfiniteQuery({
    queryKey: claveLista(filtro),
    queryFn: ({ pageParam }) => traerInbox({ ...paramsDeFiltro(filtro), page: String(pageParam), limit: '50' }),
    initialPageParam: 1 as number,
    getNextPageParam: (ultima: PaginaInbox): number | undefined => (ultima.hayMas ? ultima.page + 1 : undefined),
    refetchOnWindowFocus: false,
    staleTime: 15_000,
  })
  const items = useMemo(() => itemsDe(lista.data), [lista.data])
  const { fetchNextPage } = lista
  const cargarMas = useCallback(() => void fetchNextPage(), [fetchNextPage])

  const { data: conteos } = useQuery({
    queryKey: CLAVE_CONTEOS,
    queryFn: async () => {
      const res = await fetch('/api/inbox?conteos=true')
      if (!res.ok) throw new Error('Error al contar el Inbox')
      return ((await res.json()) as { data: Record<PestanaInbox | `${PestanaInbox}SinLeer`, number> }).data
    },
    refetchOnWindowFocus: false,
    staleTime: 15_000,
  })

  // Conversación abierta desde un link o una notificación que no está entre las cargadas
  const enLista = selectedConvId ? items.find((i) => i.conversationId === selectedConvId) : undefined
  const buscarSuelta = selectedConvId ?? (initLeadId && !initConvId ? initLeadId : null)
  const { data: suelta } = useQuery({
    queryKey: claveSuelta(buscarSuelta ?? ''),
    queryFn: async () => (await traerInbox(selectedConvId ? { conversation: selectedConvId } : { lead: initLeadId! })).data[0] ?? null,
    enabled: !!buscarSuelta && !enLista,
    staleTime: 15_000,
  })
  const selectedItem = enLista ?? (suelta && (!selectedConvId || suelta.conversationId === selectedConvId) ? suelta : null)

  // ?lead= (links viejos): abre la conversación de ese lead
  useEffect(() => {
    if (!selectedConvId && suelta) setSelectedConvId(suelta.conversationId)
  }, [suelta, selectedConvId])

  // Con cada mensaje se vuelve a traer solo esa conversación
  const onEvento = useCallback((ev: Record<string, unknown>) => {
    if (typeof ev.conversationId === 'string' && ev.type === 'new_message') {
      refrescarConversacion(queryClient, ev.conversationId, ev.conversationId === selectedConvId)
    } else if (ev.type === 'lead_updated') {
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
    }
  }, [queryClient, selectedConvId])
  useCrmEvents(true, onEvento)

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
        <ListaConversaciones
          items={items}
          cargando={lista.isLoading}
          hayMas={lista.hasNextPage}
          cargandoMas={lista.isFetchingNextPage}
          onCargarMas={cargarMas}
          pestana={filter}
          onPestana={setFilter}
          soloMias={isRestrictedRole}
          conteos={conteos}
          sinLeer={soloNoLeidos}
          onSinLeer={setSoloNoLeidos}
          cantSinLeer={conteos?.[`${filter}SinLeer`] ?? 0}
          texto={texto}
          onTexto={setTexto}
          seleccionada={selectedConvId}
          onElegir={(id) => { setSelectedConvId(id); setMobileView('conversation') }}
        />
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

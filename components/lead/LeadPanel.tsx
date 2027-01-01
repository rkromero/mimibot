'use client'

import { refrescarLead } from '@/lib/leads/cache'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { X, Bot, ShoppingBag, Zap, ArrowLeft } from 'lucide-react'
import RespuestasRapidasPanel from '@/components/chat/RespuestasRapidasPanel'
import QuickReplies from '@/components/chat/QuickReplies'
import { usePanelRespuestasRapidas } from '@/lib/inbox/use-respuestas-rapidas'
import { emitirInsertarTexto } from '@/lib/inbox/composer-events'
import { useEsMobile } from '@/lib/ui/use-es-mobile'
import { cn } from '@/lib/utils'
import Avatar from '@/components/shared/Avatar'
import AsignadoSelector from '@/components/shared/AsignadoSelector'
import AccionesLead from './AccionesLead'
import EstadoMuestra, { type MuestraPedidoResumen } from './EstadoMuestra'
import FichaCliente, { type ClienteDetail } from './FichaCliente'
import FichaLead from './FichaLead'
import PanelMails from './mails/PanelMails'
import Pestanas from './mails/Pestanas'
import ChatFeed from '@/components/chat/ChatFeed'
import ChatComposer from '@/components/chat/ChatComposer'
import CargarPedidoButton from '@/components/chat/CargarPedidoButton'
import { esRolReparto } from '@/lib/authz/roles'
import { PropuestasList } from './CotizadorLead'
import CotizadorCliente from './CotizadorCliente'
import MuestraModal from './MuestraModal'
import ResumenLeadChips from './ResumenLeadChips'
import ArquetipoSelector from './ArquetipoSelector'
import BottomSheet from '@/components/shared/BottomSheet'
import EtapaLeadSelector from './EtapaLeadSelector'
import type { LeadWithContact, LeadTagRow, Tag } from '@/types/db'
import type { VariablesRespuesta } from '@/lib/inbox/respuestas-rapidas'
import { nombreLead } from '@/lib/clientes/nombre'
import type { Session } from 'next-auth'

// GET /api/leads/[id] devuelve tags como filas de lead_tags con el tag anidado
// (LeadTagRow[]); el shape plano (Tag[]) se contempla por compatibilidad.
type LeadWithConversation = Omit<LeadWithContact, 'tags'> & {
  tags: Tag[] | LeadTagRow[]
  conversation?: { id: string }
  /** Pedido de muestra CDA más reciente del lead (null si nunca se cargó) */
  muestraPedido?: MuestraPedidoResumen | null
}

type Pestana = 'chat' | 'ficha' | 'mails'
const PESTANAS_COMPU: [Pestana, string][] = [['chat', 'Conversación'], ['mails', 'Mails']]
const PESTANAS_CELULAR: [Pestana, string][] = [['chat', 'Conversación'], ['ficha', 'Ficha'], ['mails', 'Mails']]

type Props = {
  /** Present for lead conversations (and for backwards-compat callers like KanbanBoard) */
  leadId?: string | null
  /** Present for client conversations */
  clienteId?: string | null
  /** Explicit conversation ID — preferred over lead.conversation.id when provided */
  conversationId?: string | null
  tipo?: 'cliente' | 'lead'
  /** Display name from inbox list (nombre de la persona) */
  nombre?: string | null
  /** Empresa / marca from inbox list (hasta que carguen el lead o el cliente) */
  empresa?: string | null
  contactPhone?: string | null
  onClose: () => void
  user: Session['user']
  mobileMode?: boolean
  /** When true, renders inline (no fixed overlay). Used by InboxView desktop. */
  embedded?: boolean
}

export default function LeadPanel({
  leadId,
  clienteId,
  conversationId,
  tipo,
  nombre,
  empresa: empresaInicial,
  contactPhone,
  onClose,
  user,
  mobileMode,
  embedded = false,
}: Props) {
  const queryClient = useQueryClient()
  const isClienteMode = tipo === 'cliente' || (!leadId && !!clienteId)

  const { data: lead, isLoading, isError } = useQuery<LeadWithConversation>({
    queryKey: ['lead', leadId],
    queryFn: async () => {
      const res = await fetch(`/api/leads/${leadId}`)
      if (!res.ok) throw new Error('Error al cargar lead')
      const json = await res.json() as { data: LeadWithConversation }
      return json.data
    },
    enabled: !isClienteMode && !!leadId,
    retry: false,
  })

  const { data: cliente } = useQuery<ClienteDetail>({
    queryKey: ['cliente-detail', clienteId],
    queryFn: async () => {
      const res = await fetch(`/api/clientes/${clienteId}`)
      if (!res.ok) throw new Error('Error al cargar cliente')
      const json = await res.json() as { data: ClienteDetail }
      return json.data
    },
    enabled: isClienteMode && !!clienteId,
    retry: false,
  })

  const effectiveConvId = conversationId ?? lead?.conversation?.id ?? null

  // Datos con los que se completan {nombre}, {empresa} y {producto} en las respuestas rápidas
  const empresaActual = (isClienteMode ? cliente?.empresa : lead?.empresa) ?? empresaInicial ?? null
  const variablesRespuesta: VariablesRespuesta = isClienteMode
    ? { nombre: nombre ?? [cliente?.nombre, cliente?.apellido].filter(Boolean).join(' '), empresa: empresaActual }
    : { nombre: lead?.contact?.name ?? nombre, empresa: empresaActual, producto: lead?.productInterest }
  // Cabeceras: empresa como línea principal y la persona debajo (si hay empresa)
  const encabezado = nombreLead(variablesRespuesta.nombre ?? null, empresaActual)

  // Panel de respuestas rápidas al lado del chat (desktop); el botón ⚡ de la
  // cabecera "Conversación" lo abre y cierra.
  const [rrAbierto, toggleRr] = usePanelRespuestasRapidas()

  // En el celular, el panel flotante (kanban, ficha del cliente) usa el layout
  // mobile a pantalla completa en vez de las dos columnas de escritorio.
  const esMobile = useEsMobile()
  const [qrOpen, setQrOpen] = useState(false)

  // ── Muestra CDA ──────────────────────────────────────────────────────────────
  // Disponible para todos los leads, sin importar el tag de origen.
  // El botón abre el modal con el paso "Entrega" (retiro / expreso); el pedido
  // se crea desde el modal y acá solo guardamos el id para linkearlo.
  const [muestraPedidoId, setMuestraPedidoId] = useState<string | null>(null)
  const [muestraModalOpen, setMuestraModalOpen] = useState(false)
  // Celular: hoja inferior con las acciones del lead (ver ResumenLeadChips)
  const [accionesOpen, setAccionesOpen] = useState(false)
  // Pestaña "Mails" al lado de la conversación
  const [pestana, setPestana] = useState<Pestana>('chat')
  const enMails = pestana === 'mails'

  useEffect(() => {
    setMuestraPedidoId(null)
    setMuestraModalOpen(false)
    setAccionesOpen(false)
    setPestana('chat')
  }, [leadId])

  // Abrir el panel marca el lead como visto (lo hace el GET): se refresca
  // su tarjeta para que el "Nuevo" se apague al volver.
  const loadedLeadId = lead?.id ?? null
  useEffect(() => {
    if (!loadedLeadId) return
    refrescarLead(queryClient, loadedLeadId)
  }, [loadedLeadId, queryClient])

  // El bot se prende y se apaga solo (deriva, propuesta enviada, vendedor que
  // toma la charla): con cada evento del lead se vuelve a leer su estado para
  // que el switch y el "Bot activo" no queden viejos.
  const onEventoCrm = useCallback((ev: Record<string, unknown>) => {
    if (leadId && ev.leadId === leadId) void queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
  }, [leadId, queryClient])
  useCrmEvents(!isClienteMode && !!leadId, onEventoCrm)

  // Fábrica y reparto no cargan pedidos: no ven el botón.
  const puedeCargarPedido = !!effectiveConvId && user.role !== 'fabrica' && !esRolReparto(user.role)
  const botonPedido = (compacto: boolean, className?: string) => puedeCargarPedido && (
    <CargarPedidoButton leadId={isClienteMode ? null : leadId} clienteId={clienteId} compacto={compacto} className={className} />
  )

  // Muestra recién cargada en esta sesión, hasta que el lead se refresque
  const muestra: MuestraPedidoResumen | null = lead?.muestraPedido ?? (muestraPedidoId
    ? { id: muestraPedidoId, estado: 'pendiente_aprobacion', metodoEntrega: null, expresoNombre: null, entregadoAt: null, conFoto: false }
    : null)
  const acciones = (enHoja = false) => lead && (
    <>
      {muestra && <EstadoMuestra pedido={muestra} />}
      <AccionesLead
        key={lead.id}
        lead={lead}
        muestraEnCurso={!!muestra && !['cancelado', 'entregado'].includes(muestra.estado)}
        tuvoMuestra={!!muestra && muestra.estado !== 'cancelado'}
        puedeCargarPedido={puedeCargarPedido}
        onEnviarMuestra={() => { setAccionesOpen(false); setMuestraModalOpen(true) }}
        abierto={enHoja}
      />
    </>
  )
  const modalMuestra = muestraModalOpen && leadId && (
    <MuestraModal
      leadId={leadId}
      onClose={() => setMuestraModalOpen(false)}
      onCreated={(pedidoId) => { setMuestraPedidoId(pedidoId); setMuestraModalOpen(false) }}
    />
  )

  // ── Mobile mode ──────────────────────────────────────────────────────────────
  const modoMobile = mobileMode || (!embedded && esMobile === true)
  if (modoMobile) {
    let inner: ReactNode
    if (!isClienteMode && isLoading) {
      inner = (
        <div className="flex items-center justify-center w-full h-full text-sm text-muted-foreground">
          Cargando...
        </div>
      )
    } else if (!isClienteMode && (isError || !lead)) {
      inner = (
        <div className="flex flex-col items-center justify-center gap-3 w-full h-full text-sm text-muted-foreground">
          <p>No se pudo cargar el lead.</p>
          <button
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: ['inbox'] })
              onClose()
            }}
            className="px-3 py-1.5 rounded-md border border-border text-xs hover:bg-accent transition-colors"
          >
            Cerrar
          </button>
        </div>
      )
    } else {
      // El chat ocupa toda la pantalla. Lo que antes se apilaba arriba (muestra,
      // cotizar / llamada / recordar / último seguimiento, etapa, propuestas)
      // vive en la hoja "Acciones"; una línea de chips resume el estado.
      inner = (
        <div className="flex flex-col w-full h-full min-h-0">
          {!isClienteMode && leadId && lead && (
            <Pestanas leadId={leadId} opciones={PESTANAS_CELULAR} activa={pestana} onCambio={setPestana} className="h-11 shrink-0 border-b border-border px-4" />
          )}
          {isClienteMode && clienteId && <CotizadorCliente key={clienteId} clienteId={clienteId} compacto accion={botonPedido(true, 'ml-auto min-h-[44px]')} />}
          {enMails && leadId && <div className="flex-1 min-h-0"><PanelMails key={leadId} leadId={leadId} /></div>}
          {/* La ficha completa, que antes solo se veía en la compu */}
          {pestana === 'ficha' && lead && (
            <div className="flex-1 min-h-0 overflow-y-auto">
              <FichaLead lead={lead} isAdmin={user.role === 'admin'} onVerMails={() => setPestana('mails')} />
            </div>
          )}
          {!isClienteMode && leadId && lead && pestana === 'chat' && (
            <ResumenLeadChips leadId={leadId} lead={lead} onAbrir={() => setAccionesOpen(true)} accion={botonPedido(true, 'min-h-[36px]')} />
          )}
          {modalMuestra}
          {!isClienteMode && leadId && lead && (
            <BottomSheet open={accionesOpen} onClose={() => setAccionesOpen(false)} title="Acciones del lead">
              <div className="-mx-4 -mt-1">
                <ArquetipoSelector leadId={leadId} campos={lead.customFields} mobile />
                {acciones(true)}
                <EtapaLeadSelector
                  leadId={leadId}
                  stage={lead.stage}
                  leadName={lead.contact?.name ?? nombre ?? null}
                  mobile
                />
                <PropuestasList destino={{ tipo: 'lead', id: leadId }} mobile />
              </div>
            </BottomSheet>
          )}
          {/* Escondido y no desmontado: si no, se pierde lo que se estaba escribiendo */}
          <div className={cn('flex flex-1 min-h-0 flex-col', pestana !== 'chat' && 'hidden')}>
          {effectiveConvId ? (
            <>
              <ChatFeed conversationId={effectiveConvId} />
              <ChatComposer conversationId={effectiveConvId} leadId={leadId ?? undefined} variables={variablesRespuesta} />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <p className="text-sm text-muted-foreground">
                {isClienteMode
                  ? 'Este cliente no tiene conversación de WhatsApp.'
                  : 'Este lead no tiene conversación de WhatsApp.'}
              </p>
            </div>
          )}
          </div>
        </div>
      )
    }

    // El inbox mobile ya pone su propia cabecera (InboxView); acá solo el contenido.
    if (mobileMode) return inner

    // Panel flotante en el celular (kanban, ficha del cliente): pantalla
    // completa por encima de la barra inferior, con cabecera para volver y ⚡.
    return (
      <div className="fixed inset-0 z-[60] flex flex-col bg-background">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card shrink-0">
          <button
            onClick={onClose}
            className="p-2 -ml-2 text-muted-foreground min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Volver"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-foreground truncate">{encabezado.principal || '...'}</p>
            <p className="text-xs text-muted-foreground flex items-center gap-1 truncate">
              {encabezado.secundario && <span className="truncate">{encabezado.secundario} ·</span>}
              {!isClienteMode && lead?.botEnabled ? (
                <>
                  <Bot size={11} />
                  Bot activo
                </>
              ) : (
                'WhatsApp'
              )}
              {!isClienteMode && lead && (
                <AsignadoSelector leadId={leadId} assignedTo={lead.assignedTo} nombre={lead.assignedUser?.name} color={lead.assignedUser?.avatarColor} isAdmin={user.role === 'admin'} className="ml-1" />
              )}
            </p>
          </div>
          {effectiveConvId && (
            <button
              onClick={() => setQrOpen(true)}
              className="p-2 text-primary min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Respuestas rápidas"
              title="Respuestas rápidas"
            >
              <Zap size={18} />
            </button>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">{inner}</div>
        <QuickReplies
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          onSelect={(text) => {
            if (effectiveConvId) emitirInsertarTexto({ conversationId: effectiveConvId, text })
            setQrOpen(false)
          }}
          variables={variablesRespuesta}
        />
      </div>
    )
  }

  // Panel flotante: hasta saber el ancho del viewport no se pinta nada, para
  // no mostrar un instante las dos columnas de escritorio en el celular.
  if (!embedded && esMobile === null) return null

  // ── Desktop mode ─────────────────────────────────────────────────────────────

  // Cliente mode: panel with full client data
  if (isClienteMode) {
    const clienteInner = (
      <div className="flex w-full h-full overflow-hidden">
        {clienteId && <FichaCliente clienteId={clienteId} nombre={nombre} empresa={empresaInicial} contactPhone={contactPhone} onClose={onClose} />}

        {/* Columna derecha: chat + respuestas rápidas */}
        <div className="flex flex-1 min-w-0">
          <div className="flex flex-col flex-1 min-w-0">
            <div className="flex items-center gap-2 px-4 h-12 border-b border-border shrink-0">
              <ShoppingBag size={14} className="text-muted-foreground" />
              <span className="text-sm font-medium text-foreground truncate">Conversación</span>
              <div className="ml-auto flex items-center gap-2 shrink-0">
                {botonPedido(embedded, embedded ? 'h-8' : undefined)}
                {effectiveConvId && !(embedded && rrAbierto) && <BotonRespuestasRapidas abierto={rrAbierto} onClick={toggleRr} />}
              </div>
            </div>
            {effectiveConvId ? (
              <>
                <ChatFeed conversationId={effectiveConvId} />
                <ChatComposer conversationId={effectiveConvId} variables={variablesRespuesta} />
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center">
                <p className="text-sm text-muted-foreground">Sin conversación disponible.</p>
              </div>
            )}
          </div>
          {effectiveConvId && (
            <RespuestasRapidasPanel
              conversationId={effectiveConvId}
              variables={variablesRespuesta}
              abierto={rrAbierto}
              onToggle={toggleRr}
              className="hidden md:flex"
            />
          )}
        </div>
      </div>
    )

    if (embedded) {
      return (
        <div className="flex w-full h-full min-h-0 bg-background border-l border-border">
          {clienteInner}
        </div>
      )
    }
    return (
      <div className="fixed inset-y-0 right-0 flex z-40">
        <button className="fixed inset-0 bg-black/10 dark:bg-black/30" onClick={onClose} aria-label="Cerrar" />
        <div className={cn(
          'relative flex ml-auto max-w-full h-full bg-background border-l border-border shadow-md transition-[width] duration-150',
          // Más ancho con el panel de respuestas rápidas abierto, para no achicar el chat
          rrAbierto ? 'w-[1040px]' : 'w-[780px]',
        )}>
          {clienteInner}
        </div>
      </div>
    )
  }

  // Lead mode: original behavior
  const leadInner = isLoading ? (
    <div className="flex items-center justify-center w-full text-sm text-muted-foreground">
      Cargando...
    </div>
  ) : isError || !lead ? (
    <div className="flex flex-col items-center justify-center gap-3 w-full text-sm text-muted-foreground">
      <p>No se pudo cargar el lead (puede haber sido borrado).</p>
      <button
        onClick={() => {
          void queryClient.invalidateQueries({ queryKey: ['inbox'] })
          onClose()
        }}
        className="px-3 py-1.5 rounded-md border border-border text-xs hover:bg-accent transition-colors"
      >
        Cerrar
      </button>
    </div>
  ) : (
    <div className="flex w-full h-full overflow-hidden">
      {modalMuestra}
      {/* Columna izquierda: detalles del lead */}
      <div className="flex flex-col w-72 shrink-0 border-r border-border overflow-y-auto">
        <div className="flex items-center justify-between px-4 h-12 border-b border-border shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Avatar name={nombreLead(lead.contact.name, lead.empresa).principal} color="#6b7280" size="md" />
            <span className="flex flex-col min-w-0">
              <span className="text-sm font-semibold text-foreground truncate">
                {nombreLead(lead.contact.name, lead.empresa).principal}
              </span>
              {nombreLead(lead.contact.name, lead.empresa).secundario && (
                <span className="text-xs text-muted-foreground truncate">
                  {nombreLead(lead.contact.name, lead.empresa).secundario}
                </span>
              )}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-muted-foreground hover:text-foreground transition-colors duration-100 shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        <FichaLead lead={lead} isAdmin={user.role === 'admin'} acciones={acciones()} onVerMails={() => setPestana('mails')} />
      </div>

      {/* Columna derecha: chat + respuestas rápidas */}
      <div className="flex flex-1 min-w-0">
        <div className="flex flex-col flex-1 min-w-0">
          <div className="flex items-center gap-2 px-4 h-12 border-b border-border shrink-0">
            <Pestanas leadId={leadId!} opciones={PESTANAS_COMPU} activa={enMails ? 'mails' : 'chat'} onCambio={setPestana} />
            {lead.botEnabled && !enMails && (
              <span className="flex items-center gap-1 min-w-0 shrink-[99] overflow-hidden text-xs text-muted-foreground">
                <Bot size={11} className="shrink-0" />
                <span className="truncate">Bot activo</span>
              </span>
            )}
            <div className="ml-auto flex items-center gap-2 shrink-0">
              {botonPedido(embedded, embedded ? 'h-8' : undefined)}
              {effectiveConvId && !enMails && !(embedded && rrAbierto) && <BotonRespuestasRapidas abierto={rrAbierto} onClick={toggleRr} />}
            </div>
          </div>

          {enMails && <div className="flex-1 min-h-0"><PanelMails key={leadId} leadId={leadId!} /></div>}
          {/* Escondido y no desmontado: si no, se pierde lo que se estaba escribiendo */}
          <div className={cn('flex flex-1 min-h-0 flex-col', enMails && 'hidden')}>
          {effectiveConvId ? (
            <>
              <ChatFeed conversationId={effectiveConvId} />
              <ChatComposer conversationId={effectiveConvId} leadId={leadId ?? undefined} variables={variablesRespuesta} />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <p className="text-sm text-muted-foreground">
                Este lead no tiene conversación de WhatsApp.
              </p>
            </div>
          )}
          </div>
        </div>
        {effectiveConvId && !enMails && (
          <RespuestasRapidasPanel
            conversationId={effectiveConvId}
            variables={variablesRespuesta}
            abierto={rrAbierto}
            onToggle={toggleRr}
            className="hidden md:flex"
          />
        )}
      </div>
    </div>
  )

  if (embedded) {
    return (
      <div className="flex w-full h-full min-h-0 bg-background border-l border-border">
        {leadInner}
      </div>
    )
  }
  return (
    <div className="fixed inset-y-0 right-0 flex z-40">
      <button
        className="fixed inset-0 bg-black/10 dark:bg-black/30"
        onClick={onClose}
        aria-label="Cerrar"
      />
      <div className={cn(
          'relative flex ml-auto max-w-full h-full bg-background border-l border-border shadow-md transition-[width] duration-150',
          // Más ancho con el panel de respuestas rápidas abierto, para no achicar el chat, y con los mails
          enMails ? 'w-[1180px]' : rrAbierto ? 'w-[1040px]' : 'w-[780px]',
        )}>
        {leadInner}
      </div>
    </div>
  )
}

/** Botón ⚡ de la cabecera del chat: abre/cierra el panel de respuestas rápidas. */
function BotonRespuestasRapidas({ abierto, onClick }: { abierto: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'hidden md:inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
        abierto
          ? 'bg-primary/10 text-primary hover:bg-primary/15'
          : 'text-muted-foreground hover:text-foreground hover:bg-accent',
      )}
      title={abierto ? 'Ocultar respuestas rápidas' : 'Mostrar respuestas rápidas'}
      aria-label="Respuestas rápidas"
      aria-pressed={abierto}
    >
      <Zap size={13} />
      {/* Con el panel abierto (que ya lleva el título) o poco ancho, solo el ícono: deja lugar a "Cargar pedido" */}
      {!abierto && <span className="hidden xl:inline">Respuestas rápidas</span>}
    </button>
  )
}

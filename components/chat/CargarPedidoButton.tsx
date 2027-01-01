'use client'

import { refrescarLead } from '@/lib/leads/cache'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2, ShoppingCart } from 'lucide-react'
import CreatePedidoModal from '@/components/crm/pedidos/CreatePedidoModal'
import { useToast } from '@/components/shared/ToastProvider'
import { useStages } from '@/components/lead/useMoverEtapaLead'
import { cn } from '@/lib/utils'
import { claseAccion } from '@/lib/leads/acciones'

type Props = {
  /** Lead de la conversación (null si es una conversación de cliente) */
  leadId?: string | null
  /** Cliente ya conocido (conversación de cliente, o lead ya convertido) */
  clienteId?: string | null
  /** Versión del celular: texto corto (el alto lo da la fila) */
  compacto?: boolean
  /** Botón de la ficha, a todo el ancho */
  ancho?: boolean
  /** Es lo que toca según la etapa: va en rojo */
  principal?: boolean
  className?: string
}

/**
 * Botón "Cargar pedido" del chat. Va en la cabecera (en el celular, en la línea
 * de acciones de arriba) y no flotando sobre el feed, para no tapar mensajes.
 *
 * - Conversación de cliente: abre el alta de pedido con ese cliente elegido.
 * - Conversación de lead: primero asegura la ficha de cliente (la crea con
 *   los datos del lead o vincula la existente) y abre el alta con ella.
 *   Cuando el pedido queda registrado, el lead pasa solo a "Ganado": se
 *   cierra en el pipeline y la conversación sigue como la del cliente.
 */
export default function CargarPedidoButton({ leadId, clienteId, compacto, ancho, principal, className }: Props) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { data: stages = [] } = useStages()
  const [preparando, setPreparando] = useState(false)
  const [clienteListo, setClienteListo] = useState<string | null>(clienteId ?? null)
  const [abierto, setAbierto] = useState(false)

  useEffect(() => {
    setClienteListo(clienteId ?? null)
    setAbierto(false)
  }, [clienteId, leadId])

  async function abrir() {
    if (preparando) return
    if (clienteListo) {
      setAbierto(true)
      return
    }
    if (!leadId) return
    setPreparando(true)
    try {
      const res = await fetch(`/api/leads/${leadId}/cliente`, { method: 'POST' })
      const json = (await res.json()) as { data?: { clienteId: string; wasNew: boolean }; error?: string }
      if (!res.ok || !json.data) {
        toast.error(json.error ?? 'No se pudo preparar el cliente')
        return
      }
      setClienteListo(json.data.clienteId)
      if (json.data.wasNew) toast.info('Cliente creado con los datos del lead')
      void queryClient.invalidateQueries({ queryKey: ['clientes'] })
      setAbierto(true)
    } catch {
      toast.error('Error de conexión')
    } finally {
      setPreparando(false)
    }
  }

  async function marcarGanado() {
    if (!leadId) return
    const ganado = stages.find((s) => s.isWon)
    if (!ganado) return
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stageId: ganado.id }),
      })
      if (!res.ok) {
        const data = (await res.json()) as { error?: string }
        toast.error(data.error ?? 'El pedido se registró, pero no se pudo marcar el lead como ganado')
        return
      }
      toast.success(`Lead marcado como "${ganado.name}"`)
    } catch {
      toast.error('El pedido se registró, pero no se pudo marcar el lead como ganado')
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox'] })
      if (leadId) refrescarLead(queryClient, leadId)
      void queryClient.invalidateQueries({ queryKey: ['pipeline-stats'] })
    }
  }

  function onPedidoCreado() {
    void queryClient.invalidateQueries({ queryKey: ['cliente-pedidos'] })
    void queryClient.invalidateQueries({ queryKey: ['cliente-detail'] })
    if (leadId) void marcarGanado()
  }

  if (!leadId && !clienteId) return null

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={preparando}
        title="Cargar pedido"
        aria-label="Cargar pedido"
        className={ancho ? claseAccion(principal) : cn(
          'inline-flex shrink-0 items-center gap-1.5 px-2.5 rounded-md text-xs font-medium whitespace-nowrap',
          'border border-border text-foreground hover:bg-accent transition-colors disabled:opacity-80',
          !compacto && 'py-1',
          className,
        )}
      >
        {preparando ? <Loader2 size={13} className="animate-spin" /> : <ShoppingCart size={13} />}
        {preparando ? 'Preparando…' : compacto ? 'Pedido' : 'Cargar pedido'}
      </button>

      {abierto && clienteListo && (
        <CreatePedidoModal
          clienteId={clienteListo}
          onClose={() => setAbierto(false)}
          onPedidoCreado={onPedidoCreado}
        />
      )}
    </>
  )
}

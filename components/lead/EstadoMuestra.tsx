import { ExternalLink, FlaskConical } from 'lucide-react'
import Link from 'next/link'
import { formatFechaHoraAR } from '@/lib/dates'
import { cn } from '@/lib/utils'

export const ESTADO_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  pendiente_aprobacion: 'P. Aprobación',
  confirmado: 'Confirmado',
  listo_para_repartir: 'Listo',
  en_reparto: 'En reparto',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
}

export const ESTADO_COLOR: Record<string, string> = {
  pendiente: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
  pendiente_aprobacion: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  confirmado: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  listo_para_repartir: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400',
  en_reparto: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  entregado: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  cancelado: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
}

/** Resumen del pedido de muestra CDA del lead (viene con GET /api/leads/[id]). */
export type MuestraPedidoResumen = {
  id: string
  estado: string
  metodoEntrega: string | null
  expresoNombre: string | null
  entregadoAt: Date | string | null
  conFoto: boolean
}

/** Cómo viene el pedido de muestra del lead (pendiente, en reparto, entregado) y el link para verlo. */
export default function EstadoMuestra({ pedido }: { pedido: MuestraPedidoResumen }) {
  const entrega = pedido.estado === 'entregado' && pedido.entregadoAt
    ? `Entregada el ${formatFechaHoraAR(pedido.entregadoAt)}${pedido.expresoNombre ? ` por ${pedido.expresoNombre}` : ''}`
    : pedido.metodoEntrega === 'expreso'
      ? `Por expreso${pedido.expresoNombre ? ` (${pedido.expresoNombre})` : ''}`
      : pedido.metodoEntrega === 'retiro_fabrica' ? 'Para retirar en fábrica' : undefined
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
      <span
        className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium', ESTADO_COLOR[pedido.estado] ?? 'bg-muted text-muted-foreground')}
        title={entrega}
      >
        <FlaskConical size={11} />
        Muestra: {ESTADO_LABEL[pedido.estado] ?? pedido.estado}
      </span>
      <Link href={`/crm/pedidos/${pedido.id}`} className="inline-flex min-h-[44px] md:min-h-0 items-center gap-1 text-xs text-primary hover:underline">
        <ExternalLink size={12} />
        Ver pedido
      </Link>
    </div>
  )
}

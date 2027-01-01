'use client'

import { useQuery } from '@tanstack/react-query'
import { CreditCard, ExternalLink, Mail, MapPin, Phone, X } from 'lucide-react'
import Link from 'next/link'
import Avatar from '@/components/shared/Avatar'
import { nombreLead } from '@/lib/clientes/nombre'
import { cn } from '@/lib/utils'
import CotizadorCliente from './CotizadorCliente'
import { ESTADO_COLOR, ESTADO_LABEL } from './EstadoMuestra'

export type ClienteDetail = {
  id: string
  nombre: string
  apellido: string | null
  empresa: string | null
  telefono: string | null
  email: string | null
  direccion: string | null
  localidad: string | null
  provincia: string | null
  cuit: string | null
  pedidosSummary: {
    count: number
    total: string
    saldoPendiente: string
    ultimoPedidoFecha: string | null
  }
}

type PedidoItem = {
  id: string
  fecha: string
  total: string
  estado: string
  estadoPago: string
}

function fmt(value: string | number | null | undefined): string {
  const n = Number(value ?? 0)
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n)
}

function fmtFecha(value: string | null | undefined): string {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

const PAGO_LABEL: Record<string, string> = {
  impago: 'Impago',
  parcial: 'Parcial',
  pagado: 'Pagado',
}

const PAGO_COLOR: Record<string, string> = {
  impago: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  parcial: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
  pagado: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
}

type Props = {
  clienteId: string
  /** Lo que ya se sabe por la lista, hasta que carga la ficha */
  nombre?: string | null
  empresa?: string | null
  contactPhone?: string | null
  onClose: () => void
}

/** Columna izquierda del chat de un cliente: contacto, saldo y últimos pedidos. */
export default function FichaCliente({ clienteId, nombre, empresa: empresaInicial, contactPhone, onClose }: Props) {
  const { data: cliente } = useQuery<ClienteDetail>({
    queryKey: ['cliente-detail', clienteId],
    queryFn: async () => {
      const res = await fetch(`/api/clientes/${clienteId}`)
      if (!res.ok) throw new Error('Error al cargar cliente')
      const json = await res.json() as { data: ClienteDetail }
      return json.data
    },
    retry: false,
  })

  const { data: pedidosData } = useQuery<{ data: PedidoItem[] }>({
    queryKey: ['cliente-pedidos', clienteId],
    queryFn: async () => {
      const res = await fetch(`/api/pedidos?clienteId=${clienteId}&limit=5&sortBy=fecha&sortDir=desc`)
      if (!res.ok) throw new Error('Error al cargar pedidos')
      return res.json() as Promise<{ data: PedidoItem[] }>
    },
    retry: false,
  })

  const displayName = cliente
    ? [cliente.nombre, cliente.apellido].filter(Boolean).join(' ')
    : (nombre ?? 'Cliente')
  const displayEmpresa = nombreLead(displayName, cliente?.empresa ?? empresaInicial)

  const saldo = Number(cliente?.pedidosSummary?.saldoPendiente ?? 0)
  const ultimosPedidos = pedidosData?.data?.slice(0, 5) ?? []

  return (
    <div className="flex flex-col w-72 shrink-0 border-r border-border overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-12 border-b border-border shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={displayEmpresa.principal} color="#6b7280" size="md" />
          <span className="flex flex-col min-w-0">
            <span className="text-sm font-semibold text-foreground truncate">{displayEmpresa.principal}</span>
            {displayEmpresa.secundario && (
              <span className="text-xs text-muted-foreground truncate">{displayEmpresa.secundario}</span>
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

      {/* Badge cliente */}
      <div className="px-4 pt-3 pb-1">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 text-[12.65px] font-medium">
          Cliente
        </span>
      </div>

      {/* Datos de contacto */}
      <div className="px-4 py-3 border-b border-border">
        <p className="text-[12.65px] font-medium text-muted-foreground uppercase tracking-wide mb-2">Contacto</p>
        <div className="flex flex-col gap-1.5">
          <Row icon={<Phone size={12} />} value={cliente?.telefono ?? contactPhone} />
          <Row icon={<Mail size={12} />} value={cliente?.email} />
          <Row
            icon={<MapPin size={12} />}
            value={[cliente?.direccion, cliente?.localidad, cliente?.provincia].filter(Boolean).join(', ') || null}
          />
          <Row icon={<CreditCard size={12} />} label="CUIT" value={cliente?.cuit} />
        </div>
      </div>

      {clienteId && <CotizadorCliente key={clienteId} clienteId={clienteId} />}

      {/* Saldo */}
      <div className="px-4 py-3 border-b border-border">
        <p className="text-[12.65px] font-medium text-muted-foreground uppercase tracking-wide mb-2">Saldo pendiente</p>
        <span
          className={cn(
            'text-base font-semibold',
            saldo > 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground',
          )}
        >
          {fmt(saldo)}
        </span>
      </div>

      {/* Últimos pedidos */}
      <div className="px-4 py-3 flex-1">
        <p className="text-[12.65px] font-medium text-muted-foreground uppercase tracking-wide mb-2">
          Últimos pedidos
        </p>
        {ultimosPedidos.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin pedidos</p>
        ) : (
          <div className="flex flex-col gap-2">
            {ultimosPedidos.map((p) => (
              <Link
                key={p.id}
                href={`/crm/pedidos/${p.id}`}
                className="flex flex-col gap-1 p-2 rounded-md border border-border hover:bg-accent transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">{fmtFecha(p.fecha)}</span>
                  <span className="text-xs font-medium text-foreground">{fmt(p.total)}</span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <span className={cn('text-[11.5px] px-1.5 py-0.5 rounded-full font-medium', ESTADO_COLOR[p.estado] ?? 'bg-zinc-100 text-zinc-600')}>
                    {ESTADO_LABEL[p.estado] ?? p.estado}
                  </span>
                  <span className={cn('text-[11.5px] px-1.5 py-0.5 rounded-full font-medium', PAGO_COLOR[p.estadoPago] ?? 'bg-zinc-100 text-zinc-600')}>
                    {PAGO_LABEL[p.estadoPago] ?? p.estadoPago}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Footer: link ficha completa */}
      {clienteId && (
        <div className="px-4 py-3 border-t border-border shrink-0">
          <Link
            href={`/crm/clientes/${clienteId}`}
            className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
          >
            <ExternalLink size={12} />
            Ver ficha completa
          </Link>
        </div>
      )}
    </div>
  )
}

function Row({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label?: string
  value: string | null | undefined
}) {
  return (
    <div className="flex items-start gap-1.5 text-xs text-foreground">
      <span className="text-muted-foreground mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 break-words">
        {label && <span className="text-muted-foreground mr-1">{label}:</span>}
        {value ?? <span className="text-muted-foreground">—</span>}
      </span>
    </div>
  )
}

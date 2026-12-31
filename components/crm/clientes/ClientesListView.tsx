'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Phone, ChevronRight, Download, Map, List, AlertTriangle } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { useQuery } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { useUrlParam } from '@/lib/hooks/useUrlParam'
import { nombrePrincipal, nombreSecundario } from '@/lib/clientes/nombre'
import TipoClienteBadge from './TipoClienteBadge'
import LeadsSinCliente from './LeadsSinCliente'
import type { TipoCliente } from '@/lib/clientes/tipo'
import CreateClienteModal from './CreateClienteModal'
import dynamic from 'next/dynamic'
import DataTable from '@/components/data-table/DataTable'

const ClientesMap = dynamic(() => import('./ClientesMap'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-sm text-muted-foreground">Cargando mapa...</div>
    </div>
  ),
})

type Cliente = {
  id: string
  nombre: string
  apellido: string
  empresa: string | null
  email: string | null
  direccion: string | null
  localidad: string | null
  telefono: string | null
  cuit: string | null
  origen: 'manual' | 'convertido_de_lead'
  tipo: TipoCliente
  estadoActividad: 'activo' | 'inactivo' | 'perdido' | null
  asignadoA: string | null
  asignadoNombre: string | null
  asignadoColor: string | null
  geocodeStatus: string | null
  cantidadPedidos?: number
  // Balance de cuenta corriente: >0 a favor, 0 saldado, <0 debe.
  balance?: number
  createdAt: string
}

// Formatea un balance con signo y separadores AR: -$1.234,56 / $0,00 / $1.234,56
function formatBalance(value: number): string {
  const sign = value < 0 ? '-' : ''
  return `${sign}$${Math.abs(value).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const estadoActividadLabels: Record<string, string> = {
  activo: 'Activo',
  inactivo: 'Inactivo',
  perdido: 'Perdido',
}

const estadoActividadColors: Record<string, string> = {
  activo: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  inactivo: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300',
  perdido: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
}

const origenLabels: Record<string, string> = {
  manual: 'Manual',
  convertido_de_lead: 'Lead',
}
const origenColors: Record<string, string> = {
  manual: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
  convertido_de_lead: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300',
}

export default function ClientesListView() {
  const router = useRouter()
  const { data: session } = useSession()
  const isAdmin = session?.user?.role === 'admin'
  const puedeFiltrarVendedor = isAdmin || session?.user?.role === 'gerente'
  // Filtros en la URL: sobreviven a entrar a una ficha y volver
  const [filterEstado, setFilterEstado] = useUrlParam('estadoActividad')
  const [filterTipo, setFilterTipo] = useUrlParam('tipo')
  const search = useSearchParams().get('search') ?? ''
  const [filterVendedor, setFilterVendedor] = useUrlParam('asignadoA')
  const [showCreate, setShowCreate] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [mapView, setMapView] = useState(false)
  const [mapClientes, setMapClientes] = useState<Cliente[]>([])

  // Vendedores para el filtro (solo admin/gerente; el endpoint ya acota por territorio)
  const { data: vendedoresData } = useQuery<{ data: Array<{ id: string; name: string | null }> }>({
    queryKey: ['/api/users', 'vendedores-filtro-clientes'],
    queryFn: () => fetch('/api/users?role=agent,vendedor,rtv').then((r) => r.json()),
    enabled: puedeFiltrarVendedor,
    staleTime: 5 * 60_000,
  })
  const vendedores = [...(vendedoresData?.data ?? [])].sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? '', 'es'),
  )

  const selectClass =
    'px-3 py-2.5 md:py-1.5 text-[16px] md:text-sm rounded-md border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring transition-colors'

  const extraParams: Record<string, string> = {}
  if (filterEstado) extraParams['estadoActividad'] = filterEstado
  if (filterTipo) extraParams['tipo'] = filterTipo
  if (puedeFiltrarVendedor && filterVendedor) extraParams['asignadoA'] = filterVendedor

  async function handleExport() {
    setIsExporting(true)
    try {
      const res = await fetch('/api/export/clientes')
      if (!res.ok) return
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `clientes_${new Date().toISOString().split('T')[0]}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setIsExporting(false)
    }
  }

  const columns = [
    {
      key: 'nombre',
      label: 'Nombre',
      sortable: true,
      render: (row: Cliente) => (
        <span className="flex flex-col min-w-0">
          <span className="font-medium text-foreground truncate">{nombrePrincipal(row)}</span>
          {nombreSecundario(row) && (
            <span className="text-xs text-muted-foreground truncate">{nombreSecundario(row)}</span>
          )}
        </span>
      ),
    },
    {
      key: 'direccion',
      label: 'Dirección',
      render: (row: Cliente) => {
        const dir = [row.direccion, row.localidad].filter(Boolean).join(', ')
        return (
          <span className="text-muted-foreground block max-w-[260px] truncate" title={dir || undefined}>
            {dir || '—'}
          </span>
        )
      },
    },
    {
      key: 'telefono',
      label: 'Teléfono',
      render: (row: Cliente) => (
        <span className="text-muted-foreground">{row.telefono ?? '—'}</span>
      ),
    },
    {
      key: 'tipo',
      label: 'Tipo',
      render: (row: Cliente) => <TipoClienteBadge tipo={row.tipo} />,
    },
    {
      key: 'origen',
      label: 'Origen',
      render: (row: Cliente) => (
        <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', origenColors[row.origen])}>
          {origenLabels[row.origen]}
        </span>
      ),
    },
    {
      key: 'estadoActividad',
      label: 'Estado',
      sortable: true,
      render: (row: Cliente) =>
        row.estadoActividad ? (
          <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', estadoActividadColors[row.estadoActividad])}>
            {estadoActividadLabels[row.estadoActividad]}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'cantidadPedidos',
      label: 'Pedidos',
      sortable: true,
      render: (row: Cliente) => (
        <span className="font-medium text-foreground tabular-nums">
          {row.cantidadPedidos ?? 0}
        </span>
      ),
    },
    ...(isAdmin
      ? [
          {
            key: 'balance',
            label: 'Balance',
            sortable: true,
            headerClassName: 'text-right',
            className: 'text-right',
            render: (row: Cliente) => {
              const bal = row.balance ?? 0
              return (
                <span
                  className={cn(
                    'font-medium tabular-nums',
                    bal < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400',
                  )}
                >
                  {formatBalance(bal)}
                </span>
              )
            },
          },
          {
            key: 'asignadoNombre',
            label: 'Asignado a',
            render: (row: Cliente) =>
              row.asignadoNombre ? (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span
                    className="w-5 h-5 rounded-full inline-flex items-center justify-center text-white text-xs shrink-0"
                    style={{ backgroundColor: row.asignadoColor ?? '#6b7280' }}
                  >
                    {(row.asignadoNombre ?? '?')[0]?.toUpperCase()}
                  </span>
                  {row.asignadoNombre}
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
        ]
      : []),
  ]

  return (
    <div className="w-full h-full overflow-y-auto">
      <div className="p-4 md:p-6 pb-24 md:pb-6">
        <div className="flex items-center justify-between mb-4 md:mb-6">
          <h1 className="text-lg md:text-xl font-semibold text-foreground">Clientes</h1>
          <div className="flex items-center gap-2">
            <div className="flex md:hidden items-center rounded-md border border-border overflow-hidden">
              <button
                onClick={() => setMapView(false)}
                title="Lista"
                className={`p-2 transition-colors ${!mapView ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              >
                <List size={14} />
              </button>
              <button
                onClick={() => setMapView(true)}
                title="Mapa"
                className={`p-2 transition-colors ${mapView ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              >
                <Map size={14} />
              </button>
            </div>
            <div className="hidden md:flex items-center gap-2">
              <button
                onClick={() => void handleExport()}
                disabled={isExporting}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-border rounded-md text-sm text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-50"
              >
                <Download size={13} />
                CSV
              </button>
              <button
                onClick={() => setShowCreate(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 transition-colors"
              >
                <Plus size={14} />
                Agregar Cliente
              </button>
            </div>
          </div>
        </div>

        {/* Extra filters (outside DataTable) */}
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          <select
            value={filterTipo}
            onChange={(e) => setFilterTipo(e.target.value)}
            className={selectClass}
            aria-label="Tipo de cliente"
          >
            <option value="">Clientes y prospectos</option>
            <option value="cliente">Clientes</option>
            <option value="prospecto">Prospectos</option>
          </select>
          <select
            value={filterEstado}
            onChange={(e) => setFilterEstado(e.target.value)}
            className={selectClass}
          >
            <option value="">Todos los estados</option>
            <option value="activo">Activo</option>
            <option value="inactivo">Inactivo</option>
            <option value="perdido">Perdido</option>
          </select>
          {puedeFiltrarVendedor && (
            <select
              value={filterVendedor}
              onChange={(e) => setFilterVendedor(e.target.value)}
              className={selectClass}
            >
              <option value="">Todos los vendedores</option>
              {vendedores.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name ?? 'Sin nombre'}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Mobile map view */}
        {mapView && (
          <div className="md:hidden fixed inset-0 top-0 z-20 bg-background flex flex-col pt-16">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <h2 className="text-sm font-semibold">Clientes en el mapa</h2>
              <button
                onClick={() => setMapView(false)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <List size={13} />
                Lista
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <ClientesMap clientes={mapClientes} />
            </div>
          </div>
        )}

        <DataTable<Cliente>
          endpoint="/api/clientes"
          columns={columns}
          extraParams={extraParams}
          defaultPageSize={50}
          searchPlaceholder="Buscar por nombre, marca, teléfono, dirección, email, CUIT..."
          onRowClick={(row) => router.push(`/crm/clientes/${row.id}`)}
          renderMobileCard={(c) => {
            const bal = c.balance ?? 0
            return (
              <div
                key={c.id}
                onClick={() => router.push(`/crm/clientes/${c.id}`)}
                className="bg-card border border-border rounded-xl p-4 flex items-center gap-3 active:bg-accent/60 cursor-pointer transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground text-base truncate">
                    {nombrePrincipal(c)}
                  </p>
                  {nombreSecundario(c) && (
                    <p className="text-xs text-muted-foreground truncate">{nombreSecundario(c)}</p>
                  )}
                  {c.telefono && (
                    <a
                      href={`tel:${c.telefono}`}
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1.5 text-sm text-primary mt-0.5 w-fit"
                    >
                      <Phone size={13} />
                      {c.telefono}
                    </a>
                  )}
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <TipoClienteBadge tipo={c.tipo} className="px-1.5" />
                    {c.estadoActividad && (
                      <span className={cn('px-1.5 py-0.5 rounded-full text-xs font-medium', estadoActividadColors[c.estadoActividad])}>
                        {estadoActividadLabels[c.estadoActividad]}
                      </span>
                    )}
                    {c.geocodeStatus === 'failed' && (
                      <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                        <AlertTriangle size={10} />
                        Sin ubicación
                      </span>
                    )}
                    {isAdmin && (
                      <span
                        className={cn(
                          'text-xs font-medium',
                          bal < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400',
                        )}
                      >
                        {bal < 0
                          ? `Debe: ${formatBalance(Math.abs(bal))}`
                          : bal > 0
                            ? `A favor: ${formatBalance(bal)}`
                            : 'Saldado'}
                      </span>
                    )}
                  </div>
                </div>
                <ChevronRight size={18} className="text-muted-foreground shrink-0" />
              </div>
            )
          }}
          emptyMessage={search ? 'Ningún cliente coincide con la búsqueda' : 'No hay clientes registrados'}
        />

        <LeadsSinCliente search={search} />
      </div>

      <button
        onClick={() => setShowCreate(true)}
        className="fixed right-4 z-30 flex items-center gap-2 h-14 rounded-full bg-primary text-primary-foreground shadow-lg px-5 md:hidden active:scale-95 transition-transform"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 104px)' }}
        aria-label="Agregar cliente"
      >
        <Plus size={20} strokeWidth={2} />
        <span className="text-sm font-semibold pr-1">Cliente</span>
      </button>

      {showCreate && <CreateClienteModal onClose={() => setShowCreate(false)} />}
    </div>
  )
}

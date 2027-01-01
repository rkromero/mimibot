'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import EquipoResumen from './EquipoResumen'
import VendedoresGrid from './VendedoresGrid'
import RankingSection, { type GerenteEquipo } from './RankingSection'
import AlertasPanel from './AlertasPanel'
import VendedorModal from './VendedorModal'
import AdminKPISection from './AdminKPISection'
import EmbudoSection from './EmbudoSection'
import VisitasCreadasPanel from './VisitasCreadasPanel'
import { paramsAlcance, traerDatos, useKpisDashboard, useUsuariosDashboard } from './consultas'
import type { Granularidad } from '@/lib/admin/dashboard.service'

const GRANULARIDADES: Array<{ value: Granularidad; label: string }> = [
  { value: 'dia', label: 'Día' },
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mes' },
]

type Territorio = { id: string; nombre: string }

type EstadoMeta = 'en_curso' | 'cumplida' | 'no_cumplida'
type EstadoCobertura = EstadoMeta | 'na'

interface MetricaAvance {
  alcanzado: number
  pct: number
  proyeccion: number
  estado: EstadoMeta
}

interface MetricaCobertura {
  alcanzado: number | null
  pct: number | null
  proyeccion: number | null
  estado: EstadoCobertura
}

interface MetaAvance {
  meta: {
    id: string
    vendedorId: string
    periodoAnio: number
    periodoMes: number
    clientesNuevosObjetivo: number
    pedidosObjetivo: number
    montoCobradoObjetivo: string
    conversionLeadsObjetivo: string
    pctClientesConPedidoObjetivo: string
    pctPedidosPagadosObjetivo: string
    pctCobranzaObjetivo: string
  }
  clientesNuevos: MetricaAvance
  clientesPrimerPedido: MetricaAvance
  clientesCreados: number
  clientesCreadosConPedido: number
  pedidos: MetricaAvance
  pedidosSinEntregar: number
  montoCobrado: MetricaAvance
  conversionLeads: MetricaAvance
  pctClientesConPedido: MetricaCobertura
  pctPedidosPagados: MetricaCobertura
  pctCobranza: MetricaCobertura
}

interface AdminDashboardProps {
  currentAnio: number
  currentMes: number
}

function isLastWeekOfMonth(date: Date): boolean {
  const year = date.getFullYear()
  const month = date.getMonth()
  const lastDay = new Date(year, month + 1, 0).getDate()
  return date.getDate() >= lastDay - 6
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(value)
}

export default function AdminDashboard({
  currentAnio,
  currentMes,
}: AdminDashboardProps) {
  // Las tablas de metas son mensuales: usan siempre el mes actual (del servidor).
  const anio = currentAnio
  const mes = currentMes
  // Filtro global de tiempo para gráficos/KPIs/embudo.
  const [granularidad, setGranularidad] = useState<Granularidad>('dia')
  const [territorioFiltro, setTerritorioFiltro] = useState('')
  const [gerenteFiltro, setGerenteFiltro] = useState('')
  const [rankingMode, setRankingMode] = useState<'vendedor' | 'gerente'>('vendedor')
  const [selectedVendedorId, setSelectedVendedorId] = useState<string | null>(null)

  const alcance = { territorioId: territorioFiltro || undefined, gerenteId: gerenteFiltro || undefined }
  const { data: territorios = [] } = useQuery({
    queryKey: ['dashboard', 'territorios'],
    queryFn: () => traerDatos<Territorio[]>('/api/territorios', 'Error al cargar territorios'),
    staleTime: 5 * 60_000,
  })
  const { data: users = null, error: errorUsuarios } = useUsuariosDashboard()
  const gerentes = (users ?? []).filter((u) => u.role === 'gerente')

  // Las metas son mensuales y solo se ven en "Mes": recién ahí se piden
  const verMetas = granularidad === 'mes'
  const { data: equipos = [] } = useQuery({
    queryKey: ['dashboard', 'equipos'],
    queryFn: () => traerDatos<GerenteEquipo[]>('/api/admin/gerentes-equipos', 'Error al cargar equipos'),
    enabled: verMetas,
    staleTime: 5 * 60_000,
  })
  const qsAvance = paramsAlcance({ anio: String(anio), mes: String(mes) }, alcance)
  const { data: avances = null, isLoading: loading, error: errorAvances } = useQuery({
    queryKey: ['dashboard', 'avance', qsAvance],
    queryFn: () => traerDatos<MetaAvance[]>(`/api/metas/avance?${qsAvance}`, 'Error al cargar avances'),
    enabled: verMetas,
  })
  const error = (errorUsuarios ?? errorAvances)?.message ?? null

  const { data: kpis, isLoading: saldoLoading } = useKpisDashboard(granularidad, alcance)
  const saldoPorCobrar = kpis?.saldoPorCobrarTotal ?? null

  const showCargarMetas = isLastWeekOfMonth(new Date())

  return (
    <div className="space-y-6">
      {/* Period selector + filters + action button */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Filtro global Día / Semana / Mes */}
          <div className="inline-flex rounded-md border border-border p-0.5 bg-card">
            {GRANULARIDADES.map((g) => (
              <button
                key={g.value}
                type="button"
                onClick={() => setGranularidad(g.value)}
                className={
                  granularidad === g.value
                    ? 'px-3 py-1.5 text-sm font-medium rounded bg-primary text-primary-foreground'
                    : 'px-3 py-1.5 text-sm font-medium rounded text-muted-foreground hover:text-foreground transition-colors'
                }
              >
                {g.label}
              </button>
            ))}
          </div>
          {territorios.length > 0 && (
            <select
              value={territorioFiltro}
              onChange={(e) => { setTerritorioFiltro(e.target.value); setGerenteFiltro(''); setSelectedVendedorId(null) }}
              className="text-sm border border-border rounded-md px-2.5 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Todos los territorios</option>
              {territorios.map((t) => (
                <option key={t.id} value={t.id}>{t.nombre}</option>
              ))}
            </select>
          )}
          {gerentes.length > 0 && (
            <select
              value={gerenteFiltro}
              onChange={(e) => { setGerenteFiltro(e.target.value); setTerritorioFiltro(''); setSelectedVendedorId(null) }}
              className="text-sm border border-border rounded-md px-2.5 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Todos los gerentes</option>
              {gerentes.map((g) => (
                <option key={g.id} value={g.id}>{g.name ?? g.email}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-col items-end gap-2 ml-auto">
          {/* Saldo por cobrar: total histórico pendiente (impago + parcial) */}
          <div className="text-right">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Saldo por cobrar
            </p>
            {saldoLoading ? (
              <div className="mt-1 ml-auto h-6 w-28 rounded bg-muted/40 animate-pulse" />
            ) : (
              <p className="text-lg font-bold leading-tight text-foreground tabular-nums">
                {saldoPorCobrar !== null ? formatCurrency(saldoPorCobrar) : '—'}
              </p>
            )}
          </div>
          {showCargarMetas && (
            <Link
              href="/admin/metas"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors duration-100"
            >
              Cargar metas del próximo mes
            </Link>
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 rounded-lg border border-border bg-muted/30 animate-pulse"
              />
            ))}
          </div>
          <div className="h-48 rounded-lg border border-border bg-muted/30 animate-pulse" />
        </div>
      )}

      {/* KPI section: products sold, active portfolio, clients bar chart */}
      <AdminKPISection
        granularidad={granularidad}
        territorioId={territorioFiltro || undefined}
        gerenteId={gerenteFiltro || undefined}
      />

      {/* Visitas creadas por el equipo (controlado por el filtro global) */}
      <VisitasCreadasPanel granularidad={granularidad} />

      {/* Embudo de apertura: aperturas → conversión → recompras → consolidados */}
      <EmbudoSection
        granularidad={granularidad}
        territorioId={territorioFiltro || undefined}
        gerenteId={gerenteFiltro || undefined}
      />

      {/* Metas del equipo: objetivos mensuales → solo visibles en vista "Mes". */}
      {granularidad === 'mes' && !loading && !error && avances !== null && users !== null && (
        <>
          <div className="pt-2">
            <h2 className="text-lg font-semibold text-foreground">Metas del equipo</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Objetivos mensuales — mes actual
            </p>
          </div>
          <AlertasPanel
            avances={avances}
            users={users}
            anio={anio}
            mes={mes}
          />
          <EquipoResumen avances={avances} users={users} />
          <RankingSection
            avances={avances}
            users={users}
            equipos={equipos}
            modo={rankingMode}
            onModoChange={setRankingMode}
          />
          <VendedoresGrid
            avances={avances}
            users={users}
            onSelectVendedor={setSelectedVendedorId}
          />
        </>
      )}

      {/* Vendor detail modal */}
      {selectedVendedorId !== null && (
        <VendedorModal
          vendedorId={selectedVendedorId}
          anio={anio}
          mes={mes}
          onClose={() => setSelectedVendedorId(null)}
          vendedorRole={users?.find((u) => u.id === selectedVendedorId)?.role}
        />
      )}
    </div>
  )
}

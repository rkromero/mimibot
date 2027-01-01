'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDaysStrAR, todayStrAR } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { money, pct } from '@/components/admin/tablero/formato'
import { cruzarPerdidas, MINIMO_CIERRES_ETAPA, type DimensionPerdida } from '@/lib/ventas/pronostico'
import type { Embudo, InformeVentas } from '@/lib/ventas/informe'

const PERIODOS = [30, 90, 180] as const
const DIMENSIONES: { clave: DimensionPerdida; label: string }[] = [
  { clave: 'fuente', label: 'Por fuente' },
  { clave: 'arquetipo', label: 'Por arquetipo' },
  { clave: 'grado', label: 'Por grado' },
]

function dias(n: number): string {
  if (n < 1) return 'menos de un día'
  const r = Math.round(n)
  return r === 1 ? '1 día' : `${r} días`
}

const tarda = (n: number | null, desde: string) => (n === null ? null : `${dias(n)} ${desde}`)

function Selector<T extends string | number>({ opciones, valor, onChange, label }: {
  opciones: { clave: T; label: string }[]; valor: T; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-border overflow-hidden">
      {opciones.map((o) => (
        <button
          key={o.clave}
          type="button"
          aria-pressed={valor === o.clave}
          onClick={() => onChange(o.clave)}
          className={cn(
            'min-h-[40px] md:min-h-[34px] px-3 text-sm whitespace-nowrap transition-colors',
            valor === o.clave ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:bg-accent',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function EmbudoVentas({ e }: { e: Embudo }) {
  const pasos = [
    { label: 'Entraron', valor: e.entraron, tarda: null },
    { label: 'Recibieron propuesta', valor: e.propuesta, tarda: tarda(e.dias.aPropuesta, 'desde que entran') },
    { label: 'Recibieron muestra', valor: e.muestra, tarda: tarda(e.dias.aMuestra, 'desde la propuesta') },
    { label: 'Hicieron un pedido', valor: e.pedido, tarda: tarda(e.dias.aPedido, 'desde la muestra o la propuesta') },
  ]
  return (
    <section className="min-w-0 bg-card border border-border rounded-lg p-4">
      <h2 className="text-sm font-semibold text-foreground">De cada 100 leads, cuántos llegan</h2>
      <p className="text-xs text-muted-foreground mt-0.5">Leads que entraron en el período, hasta hoy. Los tiempos son la mediana: la mitad tarda menos.</p>
      <ol className="mt-4 space-y-3">
        {pasos.map((p) => {
          const parte = e.entraron > 0 ? p.valor / e.entraron : 0
          return (
            <li key={p.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-foreground">{p.label}</span>
                <span className="shrink-0 tabular-nums">
                  <b className="text-base">{Math.round(parte * 100)}</b>
                  <span className="text-muted-foreground"> de 100 ({p.valor})</span>
                </span>
              </div>
              <div className="h-2.5 mt-1 rounded-sm bg-muted overflow-hidden">
                <div className="h-full rounded-sm bg-foreground/80" style={{ width: `${parte * 100}%` }} />
              </div>
              {p.tarda && <p className="text-xs text-muted-foreground mt-1">{p.tarda}</p>}
            </li>
          )
        })}
      </ol>
      {e.dias.total !== null && (
        <p className="text-sm text-foreground mt-4">Desde que entra hasta el primer pedido: <b>{dias(e.dias.total)}</b>.</p>
      )}
    </section>
  )
}

function Pronostico({ p }: { p: InformeVentas['pronostico'] }) {
  const abierto = p.filas.reduce((s, f) => s + f.monto, 0)
  const esperado = p.filas.reduce((s, f) => s + f.esperado, 0)
  const pocos = p.filas.some((f) => f.pocosDatos)
  return (
    <section className="min-w-0 bg-card border border-border rounded-lg p-4">
      <h2 className="text-sm font-semibold text-foreground">Pronóstico</h2>
      <p className="text-xs text-muted-foreground mt-0.5">
        Propuestas abiertas por la probabilidad de cerrar en cada etapa, según los leads cerrados en los últimos 6 meses.
      </p>
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
        {[['Vendido este mes', p.vendidoMes], ['En propuestas abiertas', abierto], ['Esperable de lo abierto', esperado]].map(([l, v]) => (
          <div key={l}>
            <dt className="text-xs text-muted-foreground">{l}</dt>
            <dd className="text-xl font-semibold tabular-nums">{money(Number(v))}</dd>
          </div>
        ))}
      </dl>
      {p.filas.length > 0 && (
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="text-left font-medium pb-2 pr-3">Etapa</th>
                <th className="text-right font-medium pb-2 pl-3">Leads</th>
                <th className="text-right font-medium pb-2 pl-3">En propuestas</th>
                <th className="text-right font-medium pb-2 pl-3">Probabilidad</th>
                <th className="text-right font-medium pb-2 pl-3">Esperable</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {p.filas.map((f) => (
                <tr key={f.etapaId} className="border-t border-border/60">
                  <td className="py-2 pr-3">{f.etapa}</td>
                  <td className="py-2 pl-3 text-right">{f.leads}</td>
                  <td className="py-2 pl-3 text-right">{money(f.monto)}</td>
                  <td className="py-2 pl-3 text-right">{pct(f.probabilidad, 0)}{f.pocosDatos && ' *'}</td>
                  <td className="py-2 pl-3 text-right font-medium">{money(f.esperado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pocos && (
        <p className="text-xs text-muted-foreground mt-3">
          * Por esa etapa pasaron menos de {MINIMO_CIERRES_ETAPA} leads ya cerrados: se usa el promedio general. Tomalo como orientación.
        </p>
      )}
    </section>
  )
}

function PorQueSePierde({ datos }: { datos: InformeVentas['perdidas'] }) {
  const [dimension, setDimension] = useState<DimensionPerdida>('fuente')
  const cruce = cruzarPerdidas(datos, dimension)
  const maximo = Math.max(1, ...cruce.filas.flatMap((f) => f.celdas))
  return (
    <section className="min-w-0 bg-card border border-border rounded-lg p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Por qué se pierde</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Leads que se cerraron como perdidos en el período.</p>
        </div>
        <Selector label="Cruzar los motivos" opciones={DIMENSIONES} valor={dimension} onChange={setDimension} />
      </div>
      {cruce.filas.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6">No se perdió ningún lead en este período.</p>
      ) : (
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground align-bottom">
                <th className="text-left font-medium pb-2 pr-3">Motivo</th>
                <th className="text-right font-medium pb-2 px-3">Total</th>
                {cruce.columnas.map((c) => <th key={c} className="text-center font-medium pb-2 px-2 min-w-[76px]">{c}</th>)}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {cruce.filas.map((f) => (
                <tr key={f.motivo} className="border-t border-border/60">
                  <td className="py-2 pr-3 min-w-[150px]">{f.motivo}</td>
                  <td className="py-2 px-3 text-right font-semibold">{f.total}</td>
                  {f.celdas.map((n, i) => (
                    <td key={cruce.columnas[i]} className="p-0.5">
                      <span
                        className={cn('flex h-8 items-center justify-center rounded', n === 0 && 'text-muted-foreground/50')}
                        style={n > 0 ? { backgroundColor: `hsl(var(--primary) / ${0.06 + 0.3 * (n / maximo)})` } : undefined}
                      >
                        {n}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** Tablero → Ventas: embudo completo, pronóstico y motivos de pérdida. */
export default function VentasView() {
  const [periodo, setPeriodo] = useState<number>(90)
  const desde = addDaysStrAR(1 - periodo)
  const hasta = todayStrAR()

  const { data, isLoading, error } = useQuery<InformeVentas>({
    queryKey: ['admin-ventas', desde, hasta],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ventas?desde=${desde}&hasta=${hasta}`)
      const json = await res.json().catch(() => ({})) as { data?: InformeVentas; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudo cargar el informe')
      return json.data
    },
    staleTime: 60_000,
  })

  return (
    <div className="w-full flex-1 min-h-0 overflow-y-auto">
      <div className="p-4 md:p-6 pb-24 md:pb-6 max-w-6xl mx-auto space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-xl font-semibold text-foreground">Ventas</h1>
          <Selector label="Período" opciones={PERIODOS.map((d) => ({ clave: d as number, label: `${d} días` }))} valor={periodo} onChange={setPeriodo} />
        </div>
        {isLoading ? (
          <div className="grid lg:grid-cols-2 gap-4">{[0, 1].map((i) => <div key={i} className="h-72 rounded-lg bg-muted animate-pulse" />)}</div>
        ) : error || !data ? (
          <p className="bg-card border border-border rounded-lg p-6 text-center text-sm text-destructive">
            {error instanceof Error ? error.message : 'No se pudo cargar el informe'}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <EmbudoVentas e={data.embudo} />
              <Pronostico p={data.pronostico} />
            </div>
            <PorQueSePierde datos={data.perdidas} />
          </>
        )}
      </div>
    </div>
  )
}

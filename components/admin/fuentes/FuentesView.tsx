'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDaysStrAR, formatFechaAR, todayStrAR } from '@/lib/dates'
import { FUENTES_DESDE, noAntesDeFuentes } from '@/lib/fuentes/desde'
import type { FilaFuente, InformeFuentes } from '@/lib/fuentes/informe'
import { money, pct } from '@/components/admin/tablero/formato'
import GastoPublicidad from './GastoPublicidad'

/** Con menos leads que esto, el porcentaje cambia mucho por uno o dos casos. */
const MINIMO_CONFIABLE = 30

const PASOS = [
  { clave: 'buenos', label: 'A o B' },
  { clave: 'reuniones', label: 'Reunión' },
  { clave: 'muestras', label: 'Muestra' },
  { clave: 'compraron', label: 'Compraron' },
] as const

const inputCls =
  'px-3 py-1.5 text-sm rounded-md border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring'

function Tabla({ filas, detalle = false }: { filas: FilaFuente[]; detalle?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="text-left font-medium pb-2 pr-3">Fuente</th>
            {detalle && <th className="text-left font-medium pb-2 pr-3">Campaña</th>}
            {detalle && <th className="text-left font-medium pb-2 pr-3">Anuncio</th>}
            <th className="text-right font-medium pb-2 pl-3">Leads</th>
            {PASOS.map((p) => <th key={p.clave} className="text-right font-medium pb-2 pl-3">{p.label}</th>)}
            <th className="text-right font-medium pb-2 pl-3">Vendido</th>
            {!detalle && <th className="text-right font-medium pb-2 pl-3">Gastado</th>}
            {!detalle && <th className="text-right font-medium pb-2 pl-3">Por lead</th>}
            {!detalle && <th className="text-right font-medium pb-2 pl-3">Por cliente</th>}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={`${f.fuente}|${f.campania}|${f.anuncio}`} className="border-t border-border/60">
              <td className="py-2 pr-3 whitespace-nowrap">
                {f.fuente}
                {f.leads < MINIMO_CONFIABLE && <span className="ml-1.5 text-xs text-muted-foreground">pocos datos</span>}
              </td>
              {detalle && <td className="py-2 pr-3 max-w-56 truncate" title={f.campania ?? ''}>{f.campania || '—'}</td>}
              {detalle && <td className="py-2 pr-3 max-w-56 truncate" title={f.anuncio ?? ''}>{f.anuncio || '—'}</td>}
              <td className="py-2 pl-3 text-right tabular-nums font-medium">{f.leads}</td>
              {PASOS.map((p) => (
                <td key={p.clave} className="py-2 pl-3 text-right tabular-nums whitespace-nowrap">
                  {f[p.clave]} <span className="text-xs text-muted-foreground">{f.leads ? pct(f[p.clave] / f.leads, 0) : ''}</span>
                </td>
              ))}
              <td className="py-2 pl-3 text-right tabular-nums">{money(f.vendido)}</td>
              {!detalle && <td className="py-2 pl-3 text-right tabular-nums">{f.gasto === null ? '—' : money(f.gasto)}</td>}
              {!detalle && <td className="py-2 pl-3 text-right tabular-nums">{f.gasto === null || f.leads === 0 ? '—' : money(f.gasto / f.leads)}</td>}
              {!detalle && (
                <td className="py-2 pl-3 text-right tabular-nums font-medium">
                  {f.gasto === null ? '—' : f.compraron > 0 ? money(f.gasto / f.compraron) : 'ninguno compró'}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Qué fuente trae más leads y cuál convierte más, sobre los leads que entraron en el período. */
export default function FuentesView() {
  // Lo escrito a mano puede quedar fuera de rango hasta salir del campo: la consulta usa lo corregido
  const [desdeEscrito, setDesde] = useState(noAntesDeFuentes(addDaysStrAR(-89)))
  const [hastaEscrito, setHasta] = useState(noAntesDeFuentes(todayStrAR()))
  const desde = noAntesDeFuentes(desdeEscrito)
  const hasta = hastaEscrito < desde ? desde : hastaEscrito

  const { data, isLoading, error } = useQuery<InformeFuentes>({
    queryKey: ['admin-fuentes', desde, hasta],
    queryFn: async () => {
      const res = await fetch(`/api/admin/fuentes?desde=${desde}&hasta=${hasta}`)
      const json = await res.json().catch(() => ({})) as { data?: InformeFuentes; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudo cargar el informe')
      return json.data
    },
    staleTime: 60_000,
  })

  return (
    <div className="w-full h-full overflow-y-auto">
      <div className="p-4 md:p-6 pb-24 md:pb-6 max-w-6xl mx-auto space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Fuentes de leads</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Leads que entraron en el período y hasta dónde llegaron. El porcentaje es sobre los leads de esa fuente.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input type="date" value={desdeEscrito} min={FUENTES_DESDE} max={hasta} aria-label="Desde" className={inputCls}
              onBlur={() => setDesde(desde)}
              onChange={(e) => e.target.value && setDesde(e.target.value)} />
            <input type="date" value={hastaEscrito} min={desde} aria-label="Hasta" className={inputCls}
              onBlur={() => setHasta(hasta)}
              onChange={(e) => e.target.value && setHasta(e.target.value)} />
          </div>
        </div>

        {isLoading ? (
          <div className="h-48 rounded-lg bg-muted animate-pulse" />
        ) : error || !data ? (
          <div className="bg-card border border-border rounded-lg p-6 text-center text-sm text-destructive">
            {error instanceof Error ? error.message : 'No se pudo cargar el informe'}
          </div>
        ) : data.fuentes.length === 0 ? (
          <>
          <GastoPublicidad gastos={data.gastos} />
          <div className="bg-card border border-border rounded-lg p-6 text-center text-sm text-muted-foreground">
            Todavía no entraron leads en este período. El informe cuenta desde el {formatFechaAR(FUENTES_DESDE)}.
          </div>
          </>
        ) : (
          <>
            <section className="bg-card border border-border rounded-lg p-4">
              <Tabla filas={data.fuentes} />
              <p className="text-xs text-muted-foreground mt-3">
                &quot;Sin identificar&quot; son leads de los que no se pudo saber de dónde vinieron. &quot;Pocos datos&quot;: menos de{' '}
                {MINIMO_CONFIABLE} leads, el porcentaje todavía no alcanza para comparar.
              </p>
            </section>
            <GastoPublicidad gastos={data.gastos} />
            {data.campanias.length > 0 && (
              <section className="bg-card border border-border rounded-lg p-4">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Por campaña y anuncio</p>
                <Tabla filas={data.campanias} detalle />
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

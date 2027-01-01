'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import type { Session } from 'next-auth'
import BottomSheet from '@/components/shared/BottomSheet'
import { cn } from '@/lib/utils'
import { CANALES } from '@/lib/leads/canal'
import { ARQUETIPOS, CODIGOS_ARQUETIPO } from '@/lib/leads/arquetipo'
import { useDemorado } from '@/lib/ui/use-demorado'
import { useEsMobile } from '@/lib/ui/use-es-mobile'
import type { LeadFilters } from '@/lib/validations/lead'
import type { User } from '@/types/db'

type Props = {
  user: Session['user']
  filters: LeadFilters
  onChange: (f: LeadFilters) => void
}

/** Los tres filtros de todos los días, a un toque. */
const ACCESOS = [
  { clave: 'espera', valor: 'responder', label: 'Esperan respuesta' },
  { clave: 'recordatorio', valor: 'hoy', label: 'Para llamar hoy' },
  { clave: 'muestra', valor: 'sin_avisar', label: 'Muestra sin avisar' },
] as const

const ENTRADAS = [
  { valor: 'whatsapp', label: 'Escribieron por WhatsApp' },
  { valor: 'landing', label: 'Formulario de la web' },
  { valor: 'manual', label: 'Cargados a mano' },
] as const

const selectCls =
  'w-full h-11 md:h-9 pl-2.5 pr-7 text-base md:text-sm rounded-md border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring'

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block mb-1 text-sm text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/** Filtros del Pipeline: buscador, tres accesos rápidos y el resto en "Filtros". */
export default function PipelineFilters({ user, filters, onChange }: Props) {
  const esMobile = useEsMobile()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState(filters.search ?? '')
  const buscado = useDemorado(texto.trim())

  useEffect(() => {
    if (buscado !== (filters.search ?? '')) onChange({ ...filters, search: buscado || undefined })
    // Solo cuando cambia lo escrito: si dependiera de los filtros, limpiarlos volvería a poner el texto
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscado])

  const agentes = useQuery({
    queryKey: ['agents'],
    queryFn: async () => {
      // Incluye admins: los leads también pueden estar asignados a un admin
      const res = await fetch('/api/users?role=agent,vendedor,rtv,admin')
      if (!res.ok) return []
      return ((await res.json()) as { data: User[] }).data
    },
    enabled: user.role === 'admin' && abierto,
    staleTime: 60_000,
  })

  // Lo que está puesto dentro de "Filtros" y no se ve en la fila
  const ocultos = [filters.agentId, filters.source ?? filters.canal, filters.arquetipo, filters.recordatorio === 'todos'].filter(Boolean).length
  const hayAlgo = ocultos > 0 || !!texto || ACCESOS.some((a) => filters[a.clave] === a.valor)

  function limpiar() {
    setTexto('')
    onChange({})
  }

  const campos = (
    <div className="space-y-4">
      {user.role === 'admin' && (
        <Campo label="Responsable">
          <select className={selectCls} value={filters.agentId ?? ''} onChange={(e) => onChange({ ...filters, agentId: e.target.value || undefined })}>
            <option value="">Todos</option>
            {agentes.data?.map((a) => <option key={a.id} value={a.id}>{a.name ?? a.email}</option>)}
          </select>
        </Campo>
      )}
      <Campo label="De dónde vino">
        <select
          className={selectCls}
          value={filters.canal ? `canal:${filters.canal}` : filters.source ? `source:${filters.source}` : ''}
          onChange={(e) => {
            const [tipo, valor] = [e.target.value.split(':')[0], e.target.value.slice(e.target.value.indexOf(':') + 1)]
            onChange({
              ...filters,
              canal: tipo === 'canal' ? valor as LeadFilters['canal'] : undefined,
              source: tipo === 'source' ? valor as LeadFilters['source'] : undefined,
            })
          }}
        >
          <option value="">Todos</option>
          <optgroup label="Canal">
            {CANALES.map((c) => <option key={c} value={`canal:${c}`}>{c}</option>)}
          </optgroup>
          <optgroup label="Cómo entró">
            {ENTRADAS.map((e) => <option key={e.valor} value={`source:${e.valor}`}>{e.label}</option>)}
          </optgroup>
        </select>
      </Campo>
      <Campo label="Arquetipo">
        <select className={selectCls} value={filters.arquetipo ?? ''} onChange={(e) => onChange({ ...filters, arquetipo: (e.target.value as LeadFilters['arquetipo']) || undefined })}>
          <option value="">Todos</option>
          {CODIGOS_ARQUETIPO.map((c) => <option key={c} value={c}>{ARQUETIPOS[c].nombre}</option>)}
        </select>
      </Campo>
      <Campo label="Recordatorio de llamada">
        <select className={selectCls} value={filters.recordatorio ?? ''} onChange={(e) => onChange({ ...filters, recordatorio: (e.target.value as LeadFilters['recordatorio']) || undefined })}>
          <option value="">Con o sin recordatorio</option>
          <option value="hoy">Para llamar hoy</option>
          <option value="todos">Con recordatorio</option>
        </select>
      </Campo>
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={limpiar} disabled={!hayAlgo} className="flex-1 h-11 md:h-9 rounded-md border border-border text-sm text-foreground hover:bg-accent disabled:opacity-40">Limpiar</button>
        <button type="button" onClick={() => setAbierto(false)} className="flex-1 h-11 md:h-9 rounded-md bg-foreground text-background text-sm font-medium">Listo</button>
      </div>
    </div>
  )

  return (
    <div className="relative flex flex-wrap items-center gap-2 px-4 py-2 border-b border-border">
        <div className="relative w-full md:w-auto md:flex-1 md:max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            placeholder="Buscar lead..."
            aria-label="Buscar lead por nombre, marca, mail o teléfono"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="w-full h-11 md:h-9 pl-9 pr-3 text-base md:text-sm rounded-md border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>

      <div className="flex min-w-0 items-center gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0">
        <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            aria-expanded={abierto}
            className={cn(
              'flex shrink-0 h-11 md:h-9 items-center gap-1.5 px-3 rounded-md border text-sm transition-colors',
              ocultos > 0 ? 'border-foreground text-foreground font-medium' : 'border-border text-muted-foreground hover:bg-accent',
            )}
          >
            <SlidersHorizontal size={15} />
            Filtros{ocultos > 0 && ` (${ocultos})`}
        </button>
        {ACCESOS.map((a) => {
          const puesto = filters[a.clave] === a.valor
          return (
            <button
              key={a.clave}
              type="button"
              aria-pressed={puesto}
              onClick={() => onChange({ ...filters, [a.clave]: puesto ? undefined : a.valor })}
              className={cn(
                'h-11 md:h-9 shrink-0 px-3 rounded-full border text-sm whitespace-nowrap transition-colors',
                puesto ? 'border-foreground bg-foreground text-background font-medium' : 'border-border text-muted-foreground hover:bg-accent',
              )}
            >
              {a.label}
            </button>
          )
        })}
        {hayAlgo && (
          <button type="button" onClick={limpiar} className="flex h-11 md:h-9 shrink-0 items-center gap-1 px-2 text-sm text-muted-foreground hover:text-foreground">
            <X size={14} />
            Limpiar
          </button>
        )}
      </div>

      {esMobile ? (
        <BottomSheet open={abierto} onClose={() => setAbierto(false)} title="Filtros">{campos}</BottomSheet>
      ) : abierto && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setAbierto(false)} aria-hidden />
          <div className="absolute left-4 top-full z-30 mt-1 w-80 rounded-lg border border-border bg-card p-4 shadow-lg">{campos}</div>
        </>
      )}
    </div>
  )
}

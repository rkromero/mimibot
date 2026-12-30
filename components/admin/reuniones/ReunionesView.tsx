'use client'

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Video } from 'lucide-react'
import type { Session } from 'next-auth'
import type { RespuestaReuniones, Reunion } from '@/app/api/admin/reuniones/route'
import LeadPanel from '@/components/lead/LeadPanel'
import { addDaysStrAR, fechaISO_AR, formatFechaHoraAR, todayStrAR } from '@/lib/dates'
import { cn } from '@/lib/utils'

const VISTAS = [
  { clave: 'proximas', label: 'Próximas', vacio: 'No hay reuniones agendadas.' },
  { clave: 'anteriores', label: 'Anteriores', vacio: 'No hubo reuniones en los últimos 30 días.' },
  { clave: 'canceladas', label: 'Canceladas', vacio: 'No hay reuniones canceladas.' },
] as const
type Vista = (typeof VISTAS)[number]['clave']

function vistaDe(r: Reunion, ahora: number): Vista | null {
  if (r.estado === 'cancelada') return 'canceladas'
  if (r.estado === 'reprogramada') return null // se ve en la reunión nueva como "Antes era"
  return Date.parse(r.fin) >= ahora ? 'proximas' : 'anteriores'
}

const hora = (iso: string) => formatFechaHoraAR(iso).slice(-5)

function tituloDia(dia: string): string {
  const texto = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${dia}T12:00:00Z`))
  if (dia === todayStrAR()) return `Hoy, ${texto}`
  if (dia === addDaysStrAR(1)) return `Mañana, ${texto}`
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function Fila({ r, antes, onLead }: { r: Reunion; antes: string | null; onLead: (id: string) => void }) {
  const cancelada = r.estado === 'cancelada'
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 p-4 border-t border-border/60 first:border-t-0">
      <p className={cn('w-28 shrink-0 text-sm font-semibold tabular-nums', cancelada && 'line-through text-muted-foreground')}>
        {hora(r.inicio)} a {hora(r.fin)}
      </p>
      <div className="flex-1 min-w-48 space-y-0.5">
        <p className="text-sm font-medium text-foreground">{r.nombre ?? r.email ?? 'Sin nombre'}</p>
        {r.nombre && r.email && <p className="text-xs text-muted-foreground break-all">{r.email}</p>}
        {r.respuestas.map((q, i) => (
          <p key={i} className="text-xs text-muted-foreground break-words">
            {q.pregunta && <span>{q.pregunta.replace(/[:\s]+$/, '')}: </span>}
            <span className="text-foreground">{q.respuesta}</span>
          </p>
        ))}
        {antes && <p className="text-xs text-muted-foreground">Cambió de horario. Antes era el {formatFechaHoraAR(antes, true)}.</p>}
        {cancelada && (
          <p className="text-xs text-muted-foreground">
            {r.canceloElEquipo ? 'Cancelada por ALIPRO' : 'Cancelada por la persona'}{r.motivo && `: ${r.motivo}`}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {r.leadId && (
          <button type="button" onClick={() => onLead(r.leadId!)}
            className="px-3 py-1.5 text-sm rounded-md border border-border hover:bg-accent transition-colors">
            Ver lead
          </button>
        )}
        {!cancelada && r.meet && (
          <a href={r.meet} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity">
            <Video size={15} /> Abrir Meet
          </a>
        )}
      </div>
    </li>
  )
}

/** Reuniones agendadas en Calendly, agrupadas por día. */
export default function ReunionesView({ user }: { user: Session['user'] }) {
  const [vista, setVista] = useState<Vista>('proximas')
  const [leadAbierto, setLeadAbierto] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery<RespuestaReuniones>({
    queryKey: ['admin-reuniones'],
    queryFn: async () => {
      const res = await fetch('/api/admin/reuniones')
      const json = await res.json().catch(() => ({})) as { data?: RespuestaReuniones; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudieron cargar las reuniones')
      return json.data
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  const { porVista, inicioDe } = useMemo(() => {
    const ahora = Date.now()
    const grupos: Record<Vista, Reunion[]> = { proximas: [], anteriores: [], canceladas: [] }
    for (const r of data?.reuniones ?? []) {
      const v = vistaDe(r, ahora)
      if (v) grupos[v].push(r)
    }
    grupos.anteriores.reverse()
    return { porVista: grupos, inicioDe: new Map((data?.reuniones ?? []).map((r) => [r.uri, r.inicio])) }
  }, [data])

  const dias = [...new Set(porVista[vista].map((r) => fechaISO_AR(r.inicio)))]

  return (
    <div className="w-full h-full overflow-y-auto">
      <div className="p-4 md:p-6 pb-24 md:pb-6 max-w-4xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Reuniones</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Lo que se agenda, se cancela o cambia de horario en Calendly. Hora de Argentina.
          </p>
        </div>

        {isLoading ? (
          <div className="h-48 rounded-lg bg-muted animate-pulse" />
        ) : error && !data ? (
          <div className="bg-card border border-border rounded-lg p-6 text-center text-sm text-destructive">{error.message}</div>
        ) : !data?.conectado ? (
          <div className="bg-card border border-border rounded-lg p-6 text-center text-sm text-muted-foreground">
            Falta conectar Calendly: hay que cargar la clave CALENDLY_API_TOKEN en Railway.
          </div>
        ) : (
          <>
            {error && <p className="text-sm text-destructive">{error.message} Se muestra lo último que se pudo leer.</p>}
            <div className="flex gap-1" role="tablist" aria-label="Reuniones">
              {VISTAS.map((v) => (
                <button key={v.clave} type="button" role="tab" aria-selected={vista === v.clave} onClick={() => setVista(v.clave)}
                  className={cn('px-3 py-1.5 text-sm rounded-md transition-colors',
                    vista === v.clave ? 'bg-accent text-foreground font-medium' : 'text-muted-foreground hover:bg-accent')}>
                  {v.label} <span className="tabular-nums text-xs">{porVista[v.clave].length}</span>
                </button>
              ))}
            </div>
            {dias.length === 0 && (
              <div className="bg-card border border-border rounded-lg p-8 text-center text-sm text-muted-foreground">
                <CalendarDays size={24} className="mx-auto mb-2" />
                {VISTAS.find((v) => v.clave === vista)!.vacio}
              </div>
            )}
            {dias.map((dia) => (
              <section key={dia}>
                <h2 className="text-sm font-semibold text-foreground mb-2">{tituloDia(dia)}</h2>
                <ul className="bg-card border border-border rounded-lg">
                  {porVista[vista].filter((r) => fechaISO_AR(r.inicio) === dia).map((r) => (
                    <Fila key={r.uri} r={r} onLead={setLeadAbierto}
                      antes={(r.anteriorUri && inicioDe.get(r.anteriorUri)) || null} />
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
      {leadAbierto && <LeadPanel leadId={leadAbierto} user={user} onClose={() => setLeadAbierto(null)} />}
    </div>
  )
}

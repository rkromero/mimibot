'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, List, Plus, Video } from 'lucide-react'
import type { Session } from 'next-auth'
import type { RespuestaReuniones, Reunion } from '@/app/api/admin/reuniones/route'
import AgendarModal from './AgendarModal'
import Calendario from './Calendario'
import CancelarReunionModal from './CancelarReunionModal'
import { botonCls, botonPrincipalCls } from './Modal'
import { useToast } from '@/components/shared/ToastProvider'
import LeadPanel from '@/components/lead/LeadPanel'
import { addDaysStrAR, fechaISO_AR, formatFechaHoraAR, todayStrAR } from '@/lib/dates'
import { cn } from '@/lib/utils'

const VISTAS = [
  { clave: 'proximas', label: 'Próximas', vacio: 'No hay reuniones agendadas.' },
  { clave: 'anteriores', label: 'Anteriores', vacio: 'No hubo reuniones en los últimos 30 días.' },
  { clave: 'canceladas', label: 'Canceladas', vacio: 'No hay reuniones canceladas.' },
] as const

const FORMATOS = [
  { clave: 'calendario', label: 'Calendario', icon: CalendarDays },
  { clave: 'lista', label: 'Lista', icon: List },
] as const
type Formato = (typeof FORMATOS)[number]['clave']
const CLAVE_FORMATO = 'reuniones_formato'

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

type PropsFila = {
  r: Reunion
  antes: string | null
  proxima: boolean
  onLead: (id: string) => void
  onCancelar: (r: Reunion) => void
  onCambiar: (r: Reunion) => void
}

function Fila({ r, antes, proxima, onLead, onCancelar, onCambiar }: PropsFila) {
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
      <div className="flex flex-wrap items-center gap-2">
        {proxima && <button type="button" onClick={() => onCancelar(r)} className={botonCls}>Cancelar</button>}
        {proxima && <button type="button" onClick={() => onCambiar(r)} className={botonCls}>Reprogramar</button>}
        {r.leadId && <button type="button" onClick={() => onLead(r.leadId!)} className={botonCls}>Ver lead</button>}
        {!cancelada && r.meet && (
          <a href={r.meet} target="_blank" rel="noopener noreferrer"
            className={cn(botonPrincipalCls, 'inline-flex items-center gap-1.5')}>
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
  const [nueva, setNueva] = useState(false)
  const [aCancelar, setACancelar] = useState<Reunion | null>(null)
  const [aCambiar, setACambiar] = useState<Reunion | null>(null)
  const [formato, setFormato] = useState<Formato>('calendario')
  const [dia, setDia] = useState(todayStrAR())
  const [mes, setMes] = useState(todayStrAR().slice(0, 7))
  const queryClient = useQueryClient()
  const toast = useToast()

  // Se recuerda el último formato elegido en este navegador
  useEffect(() => {
    try {
      if (localStorage.getItem(CLAVE_FORMATO) === 'lista') setFormato('lista')
    } catch { /* sin localStorage arranca en calendario */ }
  }, [])
  const elegirFormato = (f: Formato) => {
    setFormato(f)
    try { localStorage.setItem(CLAVE_FORMATO, f) } catch { /* no se recuerda */ }
  }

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

  const listo = (mensaje: string, tipo: 'success' | 'error' = 'success') => {
    setNueva(false)
    setACancelar(null)
    setACambiar(null)
    toast[tipo](mensaje)
    void queryClient.invalidateQueries({ queryKey: ['admin-reuniones'] })
  }

  const { porVista, porDia, inicioDe } = useMemo(() => {
    const ahora = Date.now()
    const grupos: Record<Vista, Reunion[]> = { proximas: [], anteriores: [], canceladas: [] }
    for (const r of data?.reuniones ?? []) {
      const v = vistaDe(r, ahora)
      if (v) grupos[v].push(r)
    }
    const calendario = new Map<string, Reunion[]>()
    for (const r of [...grupos.anteriores, ...grupos.proximas]) {
      const d = fechaISO_AR(r.inicio)
      calendario.set(d, [...(calendario.get(d) ?? []), r])
    }
    grupos.anteriores.reverse()
    return { porVista: grupos, porDia: calendario, inicioDe: new Map((data?.reuniones ?? []).map((r) => [r.uri, r.inicio])) }
  }, [data])

  const dias = [...new Set(porVista[vista].map((r) => fechaISO_AR(r.inicio)))]

  const seccionDia = (d: string, reuniones: Reunion[]) => (
    <section key={d}>
      <h2 className="text-sm font-semibold text-foreground mb-2">{tituloDia(d)}</h2>
      <ul className="bg-card border border-border rounded-lg">
        {reuniones.map((r) => (
          <Fila key={r.uri} r={r} proxima={vistaDe(r, Date.now()) === 'proximas'} onLead={setLeadAbierto} onCancelar={setACancelar} onCambiar={setACambiar}
            antes={(r.anteriorUri && inicioDe.get(r.anteriorUri)) || null} />
        ))}
        {reuniones.length === 0 && <li className="p-4 text-sm text-muted-foreground">No hay reuniones este día.</li>}
      </ul>
    </section>
  )

  return (
    <div className="w-full h-full overflow-y-auto">
      <div className="p-4 md:p-6 pb-24 md:pb-6 max-w-4xl mx-auto space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Reuniones</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Lo que se agenda, se cancela o cambia de horario en Calendly. Hora de Argentina.
            </p>
          </div>
          {data?.conectado && (
            <div className="flex items-center flex-wrap gap-2">
              <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Formato">
                {FORMATOS.map(({ clave, label, icon: Icono }) => (
                  <button key={clave} type="button" aria-pressed={formato === clave} onClick={() => elegirFormato(clave)}
                    className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 text-sm rounded transition-colors',
                      formato === clave ? 'bg-accent text-foreground font-medium' : 'text-muted-foreground hover:text-foreground')}>
                    <Icono size={15} /> {label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setNueva(true)} className={cn(botonPrincipalCls, 'inline-flex items-center gap-1.5')}>
                <Plus size={15} /> Nueva reunión
              </button>
            </div>
          )}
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
            {formato === 'calendario' ? (
              <>
                <Calendario mes={mes} onMes={setMes} dia={dia} onDia={setDia} porDia={porDia} />
                {seccionDia(dia, porDia.get(dia) ?? [])}
              </>
            ) : (
              <>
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
                {dias.map((d) => seccionDia(d, porVista[vista].filter((r) => fechaISO_AR(r.inicio) === d)))}
              </>
            )}
          </>
        )}
      </div>
      {nueva && <AgendarModal onClose={() => setNueva(false)} onListo={() => listo('Reunión agendada')} />}
      {aCambiar && (
        <AgendarModal cambiar={aCambiar} onClose={() => setACambiar(null)} onListo={(anteriorCancelada) => (anteriorCancelada
          ? listo('Horario cambiado')
          : listo('La reunión nueva quedó agendada, pero la anterior no se pudo cancelar. Cancelala desde acá.', 'error'))} />
      )}
      {aCancelar && <CancelarReunionModal r={aCancelar} onClose={() => setACancelar(null)} onListo={() => listo('Reunión cancelada')} />}
      {leadAbierto && <LeadPanel leadId={leadAbierto} user={user} onClose={() => setLeadAbierto(null)} />}
    </div>
  )
}

'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import type { Session } from 'next-auth'
import { CalendarDays, ChevronRight, FileClock, MessageCircleReply, PhoneCall, Truck, Video } from 'lucide-react'
import LeadPanel from '@/components/lead/LeadPanel'
import RecordatorioChip from '@/components/shared/RecordatorioChip'
import { formatFechaHoraAR, formatFechaInstanteAR, todayStrAR, addDaysStrAR } from '@/lib/dates'
import { haceCuanto } from '@/lib/leads/espera'
import { montoCorto } from '@/lib/leads/monto-corto'
import { useHoy } from '@/lib/hoy/use-hoy'
import type { AlcanceHoy, EsperaHoy } from '@/lib/hoy/tipos'
import { cn } from '@/lib/utils'

/** Filas a la vista por sección; el resto se abre con "Ver todos". */
const A_LA_VISTA = 6

function vence(dia: string): string {
  if (dia === todayStrAR()) return 'Vence hoy'
  if (dia === addDaysStrAR(1)) return 'Vence mañana'
  return 'Vence pasado mañana'
}

/** Inicio: una sola lista con lo que hay que atender hoy, de lo más urgente a lo menos. */
export default function HoyView({ user }: { user: Session['user'] }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const esAdmin = user.role === 'admin'
  const [alcance, setAlcance] = useState<AlcanceHoy>('mio')
  const [leadAbierto, setLeadAbierto] = useState<string | null>(null)
  const { data, isLoading, isError, refetch } = useHoy(alcance)

  const conDueno = alcance === 'equipo' || user.role === 'gerente'
  const dueno = (nombre: string | null) => (conDueno ? nombre ?? 'Sin asignar' : null)

  function abrirEspera(e: EsperaHoy) {
    if (e.leadId) setLeadAbierto(e.leadId)
    else router.push(`/inbox?conversation=${e.conversationId}${e.clienteId ? `&cliente=${e.clienteId}` : ''}`)
  }

  const nombre = user.name?.split(' ')[0]
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-4 md:p-6 pb-28 md:pb-10">
        <header className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">{nombre ? `Hola, ${nombre}` : 'Hoy'}</h1>
            <p className="text-sm text-muted-foreground mt-0.5" aria-live="polite">
              {!data ? 'Buscando lo de hoy...' : data.total === 0 ? 'No tenés nada pendiente.' : data.total === 1 ? 'Tenés 1 cosa para hacer hoy.' : `Tenés ${data.total} cosas para hacer hoy.`}
            </p>
          </div>
          {esAdmin && (
            <div role="group" aria-label="Qué mostrar" className="inline-flex rounded-md border border-border overflow-hidden">
              {([['mio', 'Lo mío'], ['equipo', 'Todo el equipo']] as const).map(([clave, label]) => (
                <button
                  key={clave}
                  type="button"
                  aria-pressed={alcance === clave}
                  onClick={() => setAlcance(clave)}
                  className={cn(
                    'min-h-[44px] md:min-h-[36px] px-3 text-sm transition-colors',
                    alcance === clave ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:bg-accent',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </header>

        {isLoading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-32 rounded-lg bg-muted animate-pulse" />)}</div>
        ) : isError || !data ? (
          <div className="rounded-lg border border-border p-6 text-center text-sm text-muted-foreground">
            <p>No se pudo cargar lo de hoy.</p>
            <button type="button" onClick={() => void refetch()} className="mt-3 min-h-[44px] px-4 rounded-md border border-border text-foreground hover:bg-accent">Probar de nuevo</button>
          </div>
        ) : data.total === 0 ? (
          <p className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
            Nadie espera respuesta y no hay llamados, muestras ni propuestas para hoy.
          </p>
        ) : (
          <div className="space-y-5">
            <Seccion titulo="Reuniones de hoy" icono={CalendarDays} filas={data.reuniones.map((r) => (
              <Fila
                key={r.uri}
                titulo={r.nombre}
                lado={`${formatFechaHoraAR(r.inicio).slice(-5)} h`}
                onClick={r.leadId ? () => setLeadAbierto(r.leadId) : () => router.push('/admin/reuniones')}
                accion={r.meet ? { href: r.meet, label: `Entrar a la reunión con ${r.nombre}`, icono: Video } : undefined}
              />
            ))} />
            <Seccion titulo="Esperan respuesta" icono={MessageCircleReply} urgente filas={data.esperan.map((e) => (
              <Fila
                key={e.conversationId}
                titulo={e.nombre}
                detalle={e.mensaje}
                lado={haceCuanto(Date.now() - Date.parse(e.desde))}
                dueno={dueno(e.asignadoNombre)}
                onClick={() => abrirEspera(e)}
              />
            ))} />
            <Seccion titulo="Para llamar" icono={PhoneCall} filas={data.llamar.map((r) => (
              <Fila
                key={r.leadId}
                titulo={r.nombre}
                detalle={r.nota ?? r.etapa ?? 'Sin nota'}
                lado={r.vencido ? <RecordatorioChip fecha={r.fecha} nota={r.nota} /> : 'Hoy'}
                dueno={dueno(r.asignadoNombre)}
                onClick={() => setLeadAbierto(r.leadId)}
                accion={r.telefono ? { href: `tel:${r.telefono}`, label: `Llamar a ${r.nombre}`, icono: PhoneCall } : undefined}
              />
            ))} />
            <Seccion titulo="Muestras que salieron y falta avisar" icono={Truck} filas={data.muestras.map((m) => (
              <Fila
                key={m.leadId}
                titulo={m.nombre}
                detalle={`${m.expresoNombre ? `Por ${m.expresoNombre}` : 'Sin expreso'}${m.conFoto ? '' : ', sin foto de la guía'}`}
                lado={formatFechaInstanteAR(m.entregadaAt, true)}
                dueno={dueno(m.asignadoNombre)}
                onClick={() => setLeadAbierto(m.leadId)}
              />
            ))} />
            <Seccion titulo="Propuestas por vencer" icono={FileClock} filas={data.propuestas.map((p) => (
              <Fila
                key={p.leadId}
                titulo={p.nombre}
                detalle={vence(p.vigenteHasta)}
                lado={p.monto ? montoCorto(p.monto) : null}
                dueno={dueno(p.asignadoNombre)}
                onClick={() => setLeadAbierto(p.leadId)}
              />
            ))} />
          </div>
        )}
      </div>

      {leadAbierto && (
        <LeadPanel
          leadId={leadAbierto}
          user={user}
          onClose={() => {
            setLeadAbierto(null)
            void queryClient.invalidateQueries({ queryKey: ['hoy'] })
          }}
        />
      )}
    </div>
  )
}

function Seccion({ titulo, icono: Icono, filas, urgente }: { titulo: string; icono: React.ElementType; filas: ReactNode[]; urgente?: boolean }) {
  const [todos, setTodos] = useState(false)
  if (filas.length === 0) return null
  const visibles = todos ? filas : filas.slice(0, A_LA_VISTA)
  return (
    <section>
      <h2 className="flex items-center gap-2 mb-2 text-sm font-semibold text-foreground">
        <Icono size={16} className={urgente ? 'text-primary' : 'text-muted-foreground'} />
        {titulo}
        <span className="text-muted-foreground font-normal tabular-nums">{filas.length}</span>
      </h2>
      <ul className="rounded-lg border border-border bg-card divide-y divide-border overflow-hidden">{visibles}</ul>
      {filas.length > A_LA_VISTA && (
        <button
          type="button"
          onClick={() => setTodos((v) => !v)}
          className="mt-1 min-h-[44px] md:min-h-[36px] px-1 text-sm text-muted-foreground hover:text-foreground"
        >
          {todos ? 'Ver menos' : `Ver los ${filas.length}`}
        </button>
      )}
    </section>
  )
}

function Fila({ titulo, detalle, lado, dueno, onClick, accion }: {
  titulo: string
  detalle?: string
  lado?: ReactNode
  dueno?: string | null
  onClick: () => void
  accion?: { href: string; label: string; icono: React.ElementType }
}) {
  const IconoAccion = accion?.icono
  return (
    <li className="flex items-stretch">
      <button type="button" onClick={onClick} className="flex flex-1 min-w-0 items-center gap-3 px-4 py-2.5 min-h-[56px] text-left hover:bg-accent/50 active:bg-accent transition-colors">
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline gap-2">
            <span className="text-sm font-medium text-foreground truncate">{titulo}</span>
            {dueno && <span className="shrink-0 text-xs text-muted-foreground">{dueno}</span>}
          </span>
          {detalle && <span className="block text-sm text-muted-foreground truncate">{detalle}</span>}
        </span>
        {lado && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{lado}</span>}
        {!accion && <ChevronRight size={16} className="shrink-0 text-muted-foreground/60" aria-hidden />}
      </button>
      {accion && IconoAccion && (
        <a
          href={accion.href}
          aria-label={accion.label}
          {...(accion.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
          className="flex w-14 shrink-0 items-center justify-center border-l border-border text-foreground hover:bg-accent/50"
        >
          <IconoAccion size={18} />
        </a>
      )}
    </li>
  )
}

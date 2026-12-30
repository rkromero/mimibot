'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Reunion } from '@/app/api/admin/reuniones/route'
import { addDaysStrAR, formatFechaHoraAR, todayStrAR } from '@/lib/dates'
import { cn } from '@/lib/utils'

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MAX_POR_DIA = 3

const utc = (dia: string) => new Date(`${dia}T12:00:00Z`)
const aDia = (d: Date) => d.toISOString().slice(0, 10)

/** Días que ocupa el mes en la grilla, de lunes a domingo. `mes` es YYYY-MM. */
export function diasDelMes(mes: string): string[] {
  const primero = utc(`${mes}-01`)
  const corrimiento = (primero.getUTCDay() + 6) % 7
  const [anio, m] = mes.split('-').map(Number)
  const cantidad = new Date(Date.UTC(anio!, m!, 0)).getUTCDate()
  const celdas = Math.ceil((corrimiento + cantidad) / 7) * 7
  return Array.from({ length: celdas }, (_, i) => aDia(new Date(primero.getTime() + (i - corrimiento) * 86_400_000)))
}

export function mesVecino(mes: string, paso: 1 | -1): string {
  const [anio, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(anio!, m! - 1 + paso, 1)).toISOString().slice(0, 7)
}

type Props = {
  mes: string
  onMes: (mes: string) => void
  dia: string
  onDia: (dia: string) => void
  porDia: Map<string, Reunion[]>
}

/** Mes con las reuniones de cada día. Al tocar un día se ve el detalle abajo. */
export default function Calendario({ mes, onMes, dia, onDia, porDia }: Props) {
  const hoy = todayStrAR()
  const titulo = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(utc(`${mes}-01`))
  // Solo hay datos de 30 días atrás a 90 adelante
  const hayAntes = mes > addDaysStrAR(-30).slice(0, 7)
  const hayDespues = mes < addDaysStrAR(90).slice(0, 7)
  const flecha = 'p-1.5 rounded-md border border-border hover:bg-accent transition-colors disabled:opacity-40 disabled:pointer-events-none'

  return (
    <section className="bg-card border border-border rounded-lg overflow-hidden" aria-label="Calendario">
      <div className="flex items-center gap-2 p-3">
        <h2 className="flex-1 text-sm font-semibold text-foreground first-letter:uppercase">{titulo}</h2>
        <button type="button" onClick={() => { onMes(hoy.slice(0, 7)); onDia(hoy) }}
          className="px-3 py-1 text-sm rounded-md border border-border hover:bg-accent transition-colors">Hoy</button>
        <button type="button" aria-label="Mes anterior" disabled={!hayAntes} onClick={() => onMes(mesVecino(mes, -1))} className={flecha}>
          <ChevronLeft size={16} />
        </button>
        <button type="button" aria-label="Mes siguiente" disabled={!hayDespues} onClick={() => onMes(mesVecino(mes, 1))} className={flecha}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="grid grid-cols-7 border-t border-border">
        {DIAS_SEMANA.map((d) => <p key={d} className="py-1.5 text-center text-xs text-muted-foreground">{d}</p>)}
      </div>
      <div className="grid grid-cols-7 gap-px bg-border border-t border-border">
        {diasDelMes(mes).map((d) => {
          const reuniones = porDia.get(d) ?? []
          return (
            <button key={d} type="button" onClick={() => onDia(d)} aria-pressed={d === dia}
              aria-label={`${Number(d.slice(8))} de ${new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', month: 'long' }).format(utc(d))}, ${reuniones.length === 1 ? '1 reunión' : `${reuniones.length} reuniones`}`}
              className={cn('flex flex-col items-stretch gap-1 min-h-14 md:min-h-24 p-1 md:p-1.5 text-left bg-card hover:bg-accent transition-colors',
                d.slice(0, 7) !== mes && 'text-muted-foreground bg-muted/40',
                d === dia && 'ring-2 ring-inset ring-primary')}>
              <span className={cn('self-start min-w-6 h-6 px-1 flex items-center justify-center text-xs tabular-nums rounded-full',
                d === hoy && 'bg-primary text-primary-foreground font-semibold')}>
                {Number(d.slice(8))}
              </span>
              {reuniones.length > 0 && (
                <span className="md:hidden self-center min-w-5 h-5 px-1 flex items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-semibold tabular-nums">
                  {reuniones.length}
                </span>
              )}
              {reuniones.slice(0, MAX_POR_DIA).map((r) => (
                <span key={r.uri} className="hidden md:block truncate rounded px-1.5 py-0.5 text-xs bg-primary/10 text-foreground">
                  <span className="font-semibold tabular-nums">{formatFechaHoraAR(r.inicio).slice(-5)}</span> {r.nombre ?? r.email ?? 'Sin nombre'}
                </span>
              ))}
              {reuniones.length > MAX_POR_DIA && (
                <span className="hidden md:block px-1.5 text-xs text-muted-foreground">{reuniones.length - MAX_POR_DIA} más</span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}

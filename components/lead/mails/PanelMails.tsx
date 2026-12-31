'use client'

import { useCallback, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import EstadoEnvio from '@/components/admin/mails/EstadoEnvio'
import VerMail from '@/components/admin/mails/VerMail'
import { Cargando, VistaMail, pedir } from '@/components/admin/mails/comun'
import { formatFechaInstanteAR, formatFechaHoraAR } from '@/lib/dates'
import { filtrosDe, grupoDe, pasaFiltro, type FiltroMail } from '@/lib/mails/resumen'
import { cn } from '@/lib/utils'
import AccionesMails from './AccionesMails'
import { GRUPO, PUNTO, useMailsLead, type DatosMails } from './comun'

type Envio = DatosMails['envios'][number]

/** Desde este ancho entran la lista y el mail elegido, uno al lado del otro. */
const ANCHO_DOS_COLUMNAS = 640

/** Todos los mails de una persona: una línea por mail, con filtros. Si hay lugar, el mail elegido al lado. */
export default function PanelMails({ leadId }: { leadId: string }) {
  const { data, error } = useMailsLead(leadId)
  const [filtro, setFiltro] = useState<FiltroMail>('todos')
  const [elegido, setElegido] = useState<string | null>(null)
  const [ancho, setAncho] = useState(false)
  const medir = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(([x]) => setAncho(x!.contentRect.width >= ANCHO_DOS_COLUMNAS))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (!data) return <div className="p-4">{error ? <p className="text-sm text-destructive">{error.message}</p> : <Cargando />}</div>
  const filtros = filtrosDe(data.envios)
  const vigente = filtros.some((f) => f.id === filtro) ? filtro : 'todos'
  const lista = data.envios.filter((e) => pasaFiltro(e, vigente))
  const abierto = data.envios.find((e) => e.id === elegido) ?? null
  const alLado = ancho ? (abierto ?? lista[0] ?? null) : null

  return (
    <div ref={medir} className="flex h-full min-h-0 w-full">
      <div className={cn('flex flex-col min-h-0 min-w-0', ancho ? 'w-[46%] min-w-[300px] shrink-0 border-r border-border' : 'flex-1')}>
        <div className="p-3 pb-2 space-y-2 shrink-0">
          <AccionesMails leadId={leadId} data={data} />
          {data.envios.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Filtrar mails">
              {filtros.map((f) => (
                <button key={f.id} type="button" aria-pressed={vigente === f.id} onClick={() => setFiltro(f.id)}
                  className={cn('shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs max-md:min-h-[36px]', vigente === f.id ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-accent')}>
                  {f.texto} {f.n}
                </button>
              ))}
            </div>
          )}
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto border-t border-border">
          {lista.map((e) => <Fila key={e.id} e={e} elegido={alLado?.id === e.id} onClick={() => setElegido(e.id)} />)}
          {lista.length === 0 && <li className="p-6 text-center text-xs text-muted-foreground">{data.envios.length === 0 ? 'Todavía no se le mandó ningún mail.' : 'Ninguno en este filtro.'}</li>}
          {data.total > data.envios.length && <li className="p-3 text-xs text-muted-foreground">Se ven los últimos {data.envios.length} de {data.total}.</li>}
        </ul>
      </div>
      {alLado && <Lectura key={alLado.id} e={alLado} />}
      {!ancho && abierto && <VerMail envioId={abierto.id} onClose={() => setElegido(null)} />}
    </div>
  )
}

function Fila({ e, elegido, onClick }: { e: Envio; elegido: boolean; onClick: () => void }) {
  const g = grupoDe(e)
  const suelto = e.campana ? 'Campaña' : e.cadena ? null : 'A mano'
  return (
    <li>
      <button type="button" onClick={onClick} aria-current={elegido || undefined} title={`${e.mail}. ${GRUPO[g]}`}
        className={cn('flex w-full items-center gap-2 px-3 h-11 md:h-9 border-b border-border/60 text-left text-sm md:text-xs', elegido ? 'bg-primary/10' : 'hover:bg-accent')}>
        <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', PUNTO[g])} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{e.mail}</span>
        <span className="sr-only">{GRUPO[g]}</span>
        {suelto && <span className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground">{suelto}</span>}
        <span className="shrink-0 text-xs text-muted-foreground">{e.enviadoAt ? formatFechaInstanteAR(e.enviadoAt, true) : GRUPO[g]}</span>
      </button>
    </li>
  )
}

/** El mail elegido, tal como lo recibió. */
function Lectura({ e }: { e: Envio }) {
  const { data, error } = useQuery<{ asunto: string; html: string }>({
    queryKey: ['mail-envio', e.id],
    queryFn: () => pedir(`/api/mail-envios/${e.id}`),
  })
  return (
    <div className="flex flex-1 min-w-0 flex-col bg-muted/40">
      <div className="shrink-0 space-y-1 border-b border-border bg-background px-3 py-2.5">
        <p className="text-sm font-semibold">{e.asunto}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <EstadoEnvio e={e} />
          <span>
            {e.enviadoAt ? formatFechaHoraAR(e.enviadoAt) : e.estado === 'pendiente' ? 'Todavía no salió' : e.motivo}
            {e.abiertoAt && `. Abierto ${formatFechaHoraAR(e.abiertoAt)}`}{e.aperturas > 1 && ` (${e.aperturas} veces)`}
          </span>
        </div>
      </div>
      <div className="flex-1 min-h-0 p-2.5">
        {data ? <VistaMail html={data.html} className="h-full" /> : error ? <p className="text-sm text-destructive">{error.message}</p> : <Cargando />}
      </div>
    </div>
  )
}

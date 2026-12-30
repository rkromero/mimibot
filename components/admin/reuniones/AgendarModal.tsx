'use client'

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { RespuestaHorarios } from '@/app/api/admin/reuniones/horarios/route'
import type { Reunion } from '@/app/api/admin/reuniones/route'
import { fechaISO_AR, formatFechaHoraAR } from '@/lib/dates'
import { cn } from '@/lib/utils'
import Modal, { botonCls, botonPrincipalCls, campoCls, enviar } from './Modal'

const diaCorto = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'numeric' })
const opcionCls = (elegida: boolean) => cn('px-3 py-1.5 text-sm tabular-nums rounded-md border transition-colors',
  elegida ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent')

type Props = {
  /** Si viene, se cambia el horario de esa reunión en vez de agendar una nueva. */
  cambiar?: Reunion
  onClose: () => void
  onListo: (anteriorCancelada: boolean) => void
}

export default function AgendarModal({ cambiar, onClose, onListo }: Props) {
  const [diaElegido, setDia] = useState<string | null>(null)
  const [inicio, setInicio] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [respuestas, setRespuestas] = useState<Record<number, string>>({})

  const { data, isLoading, error, refetch } = useQuery<RespuestaHorarios>({
    queryKey: ['reuniones-horarios'],
    queryFn: async () => {
      const res = await fetch('/api/admin/reuniones/horarios')
      const json = await res.json().catch(() => ({})) as { data?: RespuestaHorarios; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudieron cargar los horarios')
      return json.data
    },
    retry: false,
    staleTime: 0,
    gcTime: 0, // al reabrir no mostrar horarios que ya se ocuparon
  })
  const dias = [...new Set((data?.horarios ?? []).map(fechaISO_AR))]
  const dia = diaElegido && dias.includes(diaElegido) ? diaElegido : dias[0]

  // Al cambiar el horario se conserva lo que ya contestó y solo se pide lo que falte
  const preguntas = (data?.preguntas ?? []).map((p) => {
    const previa = cambiar?.respuestas.find((r) => r.pregunta === p.texto.trim())?.respuesta
    return { ...p, previa: previa && (p.opciones.length === 0 || p.opciones.includes(previa)) ? previa : undefined }
  })

  const agendar = useMutation({
    mutationFn: async () => {
      const contestadas = preguntas.flatMap((p, i) => {
        const respuesta = (p.previa ?? respuestas[i])?.trim()
        return respuesta ? [{ pregunta: p.texto, posicion: p.posicion, respuesta }] : []
      })
      if (!cambiar) {
        await enviar('/api/admin/reuniones', { inicio, nombre, email, respuestas: contestadas })
        return true
      }
      const { anteriorCancelada } = await enviar<{ anteriorCancelada: boolean }>('/api/admin/reuniones/reprogramar', {
        eventoId: cambiar.eventoId, uri: cambiar.uri, inicio, respuestas: contestadas,
      })
      return anteriorCancelada
    },
    onSuccess: onListo,
    onError: () => { setInicio(null); void refetch() },
  })

  return (
    <Modal titulo={cambiar ? 'Cambiar el horario' : 'Nueva reunión'} onClose={onClose} acciones={
      <>
        <button type="button" className={botonCls} onClick={onClose}>Volver</button>
        <button type="submit" form="nueva-reunion" disabled={!inicio || agendar.isPending} className={botonPrincipalCls}>
          {agendar.isPending ? 'Guardando...' : cambiar ? 'Cambiar el horario' : 'Agendar'}
        </button>
      </>
    }>
      <form id="nueva-reunion" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (inicio) agendar.mutate() }}>
        {cambiar && (
          <p className="text-sm text-foreground">
            {cambiar.nombre ?? cambiar.email ?? 'Sin nombre'}. Ahora es el {formatFechaHoraAR(cambiar.inicio)}.
          </p>
        )}
        {isLoading ? <div className="h-24 rounded-md bg-muted animate-pulse" />
          : error ? <p role="alert" className="text-sm text-destructive">{error.message}</p>
          : !dia ? <p className="text-sm text-muted-foreground">No hay horarios libres en Calendly para los próximos 31 días.</p>
          : (
            <>
              <div role="group" aria-label="Día" className="space-y-1">
                <p className="text-sm text-foreground">Día</p>
                <div className="flex flex-wrap gap-2">
                  {dias.map((d) => (
                    <button key={d} type="button" aria-pressed={d === dia} className={opcionCls(d === dia)}
                      onClick={() => { setDia(d); setInicio(null) }}>
                      {diaCorto.format(new Date(`${d}T12:00:00Z`)).replace('-', '/')}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Son los días que tenés abiertos en Calendly.</p>
              </div>
              <div role="group" aria-label="Horario" className="space-y-1">
                <p className="text-sm text-foreground">Horario</p>
                <div className="flex flex-wrap gap-2">
                  {data!.horarios.filter((h) => fechaISO_AR(h) === dia).map((h) => (
                    <button key={h} type="button" aria-pressed={inicio === h} className={opcionCls(inicio === h)} onClick={() => setInicio(h)}>
                      {formatFechaHoraAR(h).slice(-5)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        {!cambiar && (
          <>
            <label className="block space-y-1">
              <span className="text-sm text-foreground">Nombre</span>
              <input required maxLength={200} value={nombre} onChange={(e) => setNombre(e.target.value)} className={campoCls} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-foreground">Mail</span>
              <input type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={campoCls} />
              <span className="block text-xs text-muted-foreground">Calendly le manda ahí la invitación con el link de Meet.</span>
            </label>
          </>
        )}
        {preguntas.map((p, i) => {
          if (p.previa) return null
          const comun = {
            required: p.obligatoria,
            value: respuestas[i] ?? '',
            className: campoCls,
            onChange: (e: { target: { value: string } }) => setRespuestas((r) => ({ ...r, [i]: e.target.value })),
          }
          return (
            <label key={i} className="block space-y-1">
              <span className="text-sm text-foreground">{p.texto}{!p.obligatoria && ' (opcional)'}</span>
              {p.opciones.length > 0
                ? <select {...comun}><option value="">Elegí una opción</option>{p.opciones.map((o) => <option key={o}>{o}</option>)}</select>
                : <input maxLength={2000} {...comun} />}
            </label>
          )
        })}
        {cambiar && (
          <p className="text-xs text-muted-foreground">
            Calendly le manda a {cambiar.email} la invitación nueva y el aviso de que se canceló el horario anterior.
          </p>
        )}
        {agendar.error && <p role="alert" className="text-sm text-destructive">{agendar.error.message}</p>}
      </form>
    </Modal>
  )
}

'use client'

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { RespuestaHorarios } from '@/app/api/admin/reuniones/horarios/route'
import { addDaysStrAR, formatFechaHoraAR, todayStrAR } from '@/lib/dates'
import { cn } from '@/lib/utils'
import Modal, { botonCls, botonPrincipalCls, campoCls, enviar } from './Modal'

export default function NuevaReunionModal({ onClose, onListo }: { onClose: () => void; onListo: () => void }) {
  const [dia, setDia] = useState(addDaysStrAR(1))
  const [inicio, setInicio] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [respuestas, setRespuestas] = useState<Record<number, string>>({})

  const { data, isLoading, error, refetch } = useQuery<RespuestaHorarios>({
    queryKey: ['reuniones-horarios', dia],
    queryFn: async () => {
      const res = await fetch(`/api/admin/reuniones/horarios?dia=${dia}`)
      const json = await res.json().catch(() => ({})) as { data?: RespuestaHorarios; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudieron cargar los horarios')
      return json.data
    },
    retry: false,
    staleTime: 0,
    gcTime: 0, // al reabrir no mostrar horarios que ya se ocuparon
  })
  const preguntas = data?.preguntas ?? []

  const agendar = useMutation({
    mutationFn: () => enviar('/api/admin/reuniones', {
      inicio, nombre, email,
      respuestas: preguntas.flatMap((p, i) => {
        const respuesta = respuestas[i]?.trim()
        return respuesta ? [{ pregunta: p.texto, posicion: p.posicion, respuesta }] : []
      }),
    }),
    onSuccess: onListo,
    onError: () => { setInicio(null); void refetch() },
  })

  return (
    <Modal titulo="Nueva reunión" onClose={onClose} acciones={
      <>
        <button type="button" className={botonCls} onClick={onClose}>Volver</button>
        <button type="submit" form="nueva-reunion" disabled={!inicio || agendar.isPending} className={botonPrincipalCls}>
          {agendar.isPending ? 'Agendando...' : 'Agendar'}
        </button>
      </>
    }>
      <form id="nueva-reunion" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (inicio) agendar.mutate() }}>
        <label className="block space-y-1">
          <span className="text-sm text-foreground">Día</span>
          <input type="date" required value={dia} min={todayStrAR()} className={campoCls}
            onChange={(e) => { if (e.target.value) { setDia(e.target.value); setInicio(null) } }} />
        </label>
        <div className="space-y-1">
          <p className="text-sm text-foreground">Horario</p>
          {isLoading ? <div className="h-9 rounded-md bg-muted animate-pulse" />
            : error ? <p role="alert" className="text-sm text-destructive">{error.message}</p>
            : data!.horarios.length === 0 ? <p className="text-sm text-muted-foreground">No hay horarios libres ese día.</p>
            : (
              <div className="flex flex-wrap gap-2">
                {data!.horarios.map((h) => (
                  <button key={h} type="button" aria-pressed={inicio === h} onClick={() => setInicio(h)}
                    className={cn('px-3 py-1.5 text-sm tabular-nums rounded-md border transition-colors',
                      inicio === h ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent')}>
                    {formatFechaHoraAR(h).slice(-5)}
                  </button>
                ))}
              </div>
            )}
        </div>
        <label className="block space-y-1">
          <span className="text-sm text-foreground">Nombre</span>
          <input required maxLength={200} value={nombre} onChange={(e) => setNombre(e.target.value)} className={campoCls} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-foreground">Mail</span>
          <input type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={campoCls} />
          <span className="block text-xs text-muted-foreground">Calendly le manda ahí la invitación con el link de Meet.</span>
        </label>
        {preguntas.map((p, i) => {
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
        {agendar.error && <p role="alert" className="text-sm text-destructive">{agendar.error.message}</p>}
      </form>
    </Modal>
  )
}

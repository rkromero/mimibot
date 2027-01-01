'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AlertCircle, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { emitirInsertarTexto } from '@/lib/inbox/composer-events'
import { faltaCompletar, INDICACION_MAX, type PedidoAsistente, type ResultadoAsistente } from '@/lib/claude/asistente-reglas'

type Props = {
  conversationId: string
  /** Sin ventana de 24 hs no se puede mandar texto libre: solo queda el resumen */
  ventanaCerrada: boolean
  enviando: boolean
  /** Manda el texto por WhatsApp; resuelve true si salió */
  onEnviar: (texto: string) => Promise<boolean>
  onCerrar: () => void
}

const boton = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 text-sm font-medium rounded-md transition-colors disabled:opacity-50'
const primario = cn(boton, 'bg-primary text-primary-foreground hover:bg-primary/90')
const secundario = cn(boton, 'border border-border text-foreground hover:bg-accent')

/**
 * Ayuda con IA, arriba del cuadro de texto. Ocupa lugar del chat en vez de
 * taparlo, así la respuesta se lee al lado del último mensaje del cliente.
 * Nada se genera hasta tocar un botón y nada se manda sin "Enviar".
 */
export default function AsistenteIA({ conversationId, ventanaCerrada, enviando, onEnviar, onCerrar }: Props) {
  const [indicacion, setIndicacion] = useState('')

  const pedir = useMutation({
    mutationFn: async (body: PedidoAsistente) => {
      const res = await fetch(`/api/conversations/${conversationId}/asistente`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({})) as { data?: ResultadoAsistente; error?: string }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'La IA no respondió. Probá de nuevo en un momento.')
      return json.data
    },
  })

  const resultado = pedir.data
  const respuesta = resultado && 'respuesta' in resultado ? resultado.respuesta : null
  const resumen = resultado && 'resumen' in resultado ? resultado.resumen : null
  const incompleta = !!respuesta && faltaCompletar(respuesta)

  const pedirRespuesta = () =>
    pedir.mutate({ accion: 'respuesta', indicacion: indicacion.trim() || undefined, descartada: respuesta ?? undefined })

  return (
    <section aria-label="Ayuda con IA" className="border-b border-border px-3 pt-1 pb-3 max-h-[45dvh] overflow-y-auto">
      <div className="flex items-center gap-1.5">
        <Sparkles size={14} className="text-muted-foreground shrink-0" />
        <h3 className="flex-1 text-sm font-semibold text-foreground">
          {respuesta ? 'Respuesta propuesta' : resumen ? 'Resumen de la charla' : 'Ayuda con IA'}
        </h3>
        <button type="button" onClick={onCerrar} aria-label="Cerrar la ayuda con IA" className="-mr-2 p-3 md:p-2 text-muted-foreground hover:text-foreground">
          <X size={16} />
        </button>
      </div>

      <div aria-live="polite">
        {pedir.isPending ? (
          <div className="py-2 space-y-2">
            <p className="text-sm text-muted-foreground">Leyendo la charla...</p>
            <div className="h-3 w-full rounded bg-muted animate-pulse" />
            <div className="h-3 w-2/3 rounded bg-muted animate-pulse" />
          </div>
        ) : (
          <>
            {pedir.isError && (
              <p className="flex items-start gap-1.5 pb-2 text-sm text-destructive">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                {pedir.error.message}
              </p>
            )}
            {respuesta && (
              <>
                <p className="rounded-md bg-accent/50 px-3 py-2 text-base md:text-sm text-foreground whitespace-pre-wrap break-words">{respuesta}</p>
                <p className="pt-1.5 text-xs text-muted-foreground">
                  {incompleta ? 'Falta un dato: completalo con Editar antes de mandarla.' : 'Todavía no se envió. Revisala antes de mandarla.'}
                </p>
              </>
            )}
            {resumen && (
              <dl className="space-y-1.5">
                {resumen.map((l) => (
                  <div key={l.titulo}>
                    <dt className="text-xs font-medium text-muted-foreground">{l.titulo}</dt>
                    <dd className="text-sm text-foreground">{l.texto}</dd>
                  </div>
                ))}
              </dl>
            )}
            {!respuesta && !ventanaCerrada && (
              <input
                value={indicacion}
                onChange={(e) => setIndicacion(e.target.value)}
                maxLength={INDICACION_MAX}
                placeholder="Qué querés decirle (opcional)"
                aria-label="Qué querés decirle (opcional)"
                className={cn(
                  'w-full px-3 py-2 text-base md:text-sm rounded-md border border-border bg-background text-foreground',
                  'placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring',
                  resumen && 'mt-3',
                )}
              />
            )}
            {!respuesta && ventanaCerrada && (
              <p className={cn('text-xs text-muted-foreground', resumen && 'mt-2')}>
                Pasaron más de 24 horas desde su último mensaje: solo se puede escribir con una plantilla.
              </p>
            )}
          </>
        )}
      </div>

      {!pedir.isPending && (
        <div className="flex flex-wrap gap-2 pt-2.5">
          {respuesta ? (
            <>
              <button
                type="button"
                disabled={incompleta || enviando || ventanaCerrada}
                onClick={async () => { if (await onEnviar(respuesta)) onCerrar() }}
                className={cn(primario, 'flex-1 md:flex-none')}
              >
                {enviando ? 'Enviando...' : 'Enviar'}
              </button>
              <button
                type="button"
                disabled={enviando}
                onClick={() => { emitirInsertarTexto({ conversationId, text: respuesta }); onCerrar() }}
                className={cn(secundario, 'flex-1 md:flex-none')}
              >
                Editar
              </button>
              <button type="button" disabled={enviando} onClick={pedirRespuesta} className={cn(boton, 'text-muted-foreground hover:text-foreground')}>
                Otra versión
              </button>
            </>
          ) : (
            <>
              {!ventanaCerrada && (
                <button type="button" onClick={pedirRespuesta} className={cn(primario, 'flex-1 md:flex-none')}>Proponer respuesta</button>
              )}
              {!resumen && (
                <button type="button" onClick={() => pedir.mutate({ accion: 'resumen' })} className={cn(secundario, 'flex-1 md:flex-none')}>
                  Resumir charla
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}

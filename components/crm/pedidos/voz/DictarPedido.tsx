'use client'

import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Loader2, Keyboard, Send, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { BorradorEntrada, BorradorPedido } from '@/lib/pedidos/voz/tipos'

type Props = {
  /** Pedido que ya está armado en el formulario: si hay, el dictado es una corrección */
  actual: BorradorEntrada | null
  onResultado: (borrador: BorradorPedido, transcripcion: string) => void
}

const MAX_SEGUNDOS = 120
const TIPOS_AUDIO = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']

function tipoSoportado(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  return TIPOS_AUDIO.find((t) => MediaRecorder.isTypeSupported(t))
}

/**
 * Barra "Dictar pedido": graba un audio (o se escribe) y lo manda a
 * /api/pedidos/voz, que devuelve el pedido armado para revisar. Con un pedido
 * ya cargado, lo dictado se interpreta como corrección.
 */
export default function DictarPedido({ actual, onResultado }: Props) {
  const [estado, setEstado] = useState<'idle' | 'grabando' | 'procesando'>('idle')
  const [segundos, setSegundos] = useState(0)
  const [modoTexto, setModoTexto] = useState(false)
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ultimo, setUltimo] = useState<string | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const cancelarRef = useRef(false)

  const esCorreccion = !!actual && (actual.items.length > 0 || !!actual.cliente)

  function liberar() {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  useEffect(() => () => {
    cancelarRef.current = true
    recorderRef.current?.state === 'recording' && recorderRef.current.stop()
    liberar()
  }, [])

  async function enviar(datos: { audio?: Blob; texto?: string }) {
    setEstado('procesando')
    setError(null)
    try {
      const form = new FormData()
      if (datos.audio) {
        const ext = datos.audio.type.includes('mp4') ? 'm4a' : datos.audio.type.includes('ogg') ? 'ogg' : 'webm'
        form.append('audio', datos.audio, `pedido.${ext}`)
      }
      if (datos.texto) form.append('texto', datos.texto)
      if (esCorreccion && actual) form.append('borrador', JSON.stringify(actual))

      const res = await fetch('/api/pedidos/voz', { method: 'POST', body: form })
      const json = await res.json() as {
        data?: { transcripcion: string; borrador: BorradorPedido }
        error?: string
      }
      if (!res.ok || !json.data) throw new Error(json.error ?? 'No se pudo interpretar el pedido')
      setUltimo(json.data.transcripcion)
      setTexto('')
      setModoTexto(false)
      onResultado(json.data.borrador, json.data.transcripcion)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo interpretar el pedido')
    } finally {
      setEstado('idle')
    }
  }

  async function empezar() {
    setError(null)
    const mimeType = tipoSoportado()
    if (!navigator.mediaDevices?.getUserMedia || mimeType === undefined) {
      setError('Este navegador no permite grabar. Escribí el pedido.')
      setModoTexto(true)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const recorder = new MediaRecorder(stream, { mimeType })
      chunksRef.current = []
      cancelarRef.current = false
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data) }
      recorder.onstop = () => {
        liberar()
        if (cancelarRef.current) { setEstado('idle'); return }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType })
        if (blob.size === 0) { setEstado('idle'); setError('No se grabó nada'); return }
        void enviar({ audio: blob })
      }
      recorderRef.current = recorder
      recorder.start()
      setSegundos(0)
      setEstado('grabando')
      timerRef.current = setInterval(() => {
        setSegundos((s) => {
          if (s + 1 >= MAX_SEGUNDOS) recorder.state === 'recording' && recorder.stop()
          return s + 1
        })
      }, 1000)
    } catch {
      liberar()
      setError('No hay permiso para usar el micrófono. Habilitalo o escribí el pedido.')
    }
  }

  function terminar() {
    recorderRef.current?.state === 'recording' && recorderRef.current.stop()
  }

  function cancelar() {
    cancelarRef.current = true
    terminar()
  }

  const mmss = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`

  return (
    <div className="px-4 py-2 border-b border-border bg-muted/40 shrink-0 space-y-1.5">
      <div className="flex items-center gap-2">
        {estado === 'grabando' ? (
          <>
            <span className="flex items-center gap-1.5 text-sm font-medium text-red-600">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
              Grabando {mmss}
            </span>
            <button
              type="button"
              onClick={cancelar}
              className="ml-auto h-9 px-3 rounded-lg border border-border text-sm text-muted-foreground"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={terminar}
              className="h-9 px-3 rounded-lg bg-red-600 text-white text-sm font-medium flex items-center gap-1.5"
            >
              <Square size={14} /> Listo
            </button>
          </>
        ) : estado === 'procesando' ? (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={16} className="animate-spin" />
            {esCorreccion ? 'Aplicando la corrección…' : 'Armando el pedido…'}
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void empezar()}
              className="h-9 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium flex items-center gap-1.5"
            >
              <Mic size={16} />
              {esCorreccion ? 'Corregir por voz' : 'Dictar pedido'}
            </button>
            <button
              type="button"
              onClick={() => setModoTexto((v) => !v)}
              className={cn(
                'h-9 w-9 rounded-lg border border-border flex items-center justify-center text-muted-foreground',
                modoTexto && 'bg-accent text-foreground',
              )}
              aria-label="Escribir en vez de dictar"
              title="Escribir en vez de dictar"
            >
              <Keyboard size={16} />
            </button>
            {!modoTexto && (
              <span className="text-xs text-muted-foreground truncate">
                {esCorreccion ? 'Ej: "que sean 300 y sacá el negro"' : 'Ej: "200 alfajores blanco 70 gramos al cliente Test"'}
              </span>
            )}
          </>
        )}
      </div>

      {modoTexto && estado === 'idle' && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => { e.preventDefault(); if (texto.trim()) void enviar({ texto: texto.trim() }) }}
        >
          <input
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={esCorreccion ? 'Escribí la corrección…' : 'Escribí el pedido…'}
            className="flex-1 h-9 px-3 rounded-lg border border-border bg-background text-[16px] md:text-sm"
            maxLength={2000}
          />
          <button
            type="submit"
            disabled={!texto.trim()}
            className="h-9 w-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-50"
            aria-label="Enviar"
          >
            <Send size={15} />
          </button>
        </form>
      )}

      {ultimo && estado !== 'procesando' && (
        <p className="text-xs text-muted-foreground flex items-start gap-1">
          <span className="shrink-0">Entendí:</span>
          <span className="italic text-foreground/80 flex-1">&ldquo;{ultimo}&rdquo;</span>
          <button type="button" onClick={() => setUltimo(null)} aria-label="Ocultar" className="shrink-0">
            <X size={12} />
          </button>
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

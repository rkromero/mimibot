'use client'

import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export const inputClass = 'w-full px-3 py-2 text-sm rounded-md border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring'
export const botonPrimario = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 disabled:pointer-events-none'
export const botonSecundario = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-border text-sm font-medium hover:bg-accent disabled:opacity-50 disabled:pointer-events-none'
export const thClass = 'text-left font-medium px-4 py-2'

/** Pide a la API y devuelve `data`, o tira el error con su mensaje. */
export async function pedir<T>(url: string, metodo = 'GET', cuerpo?: unknown): Promise<T> {
  const form = cuerpo instanceof FormData
  const res = await fetch(url, {
    method: metodo,
    ...(cuerpo === undefined ? {} : form ? { body: cuerpo } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }),
  })
  const json = await res.json().catch(() => ({})) as { data?: T; error?: string }
  if (!res.ok) throw new Error(json.error ?? 'No se pudo completar. Probá de nuevo.')
  return json.data as T
}

export const textoError = (err: unknown) => (err instanceof Error ? err.message : 'Error inesperado')
export const porcentaje = (n: number, total: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : '–')

export function Interruptor({ activo, onCambio, disabled, etiqueta }: { activo: boolean; onCambio: (v: boolean) => void; disabled?: boolean; etiqueta: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={activo} aria-label={etiqueta} disabled={disabled} onClick={() => onCambio(!activo)}
      className={cn('relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50', activo ? 'bg-green-600' : 'bg-zinc-300 dark:bg-zinc-600')}
    >
      <span className={cn('absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform', activo && 'translate-x-5')} />
    </button>
  )
}

export function Modal({ titulo, onClose, children, pie, ancho = 'md:max-w-3xl' }: {
  titulo: string; onClose: () => void; children: React.ReactNode; pie?: React.ReactNode; ancho?: string
}) {
  // Al body: dentro de un panel con transform, `fixed` quedaría encerrado en él
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-end md:items-center justify-center md:p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}
        className={cn('bg-card w-full rounded-t-2xl md:rounded-xl border border-border shadow-xl flex flex-col max-h-[95dvh] md:max-h-[92vh]', ancho)}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
          <h2 className="text-base font-semibold truncate">{titulo}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded-md hover:bg-accent"><X size={18} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4">{children}</div>
        {pie && <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border flex-wrap">{pie}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** El mail dibujado, aislado de la pantalla: no corre nada de lo que traiga. */
export function VistaMail({ html, className }: { html: string; className?: string }) {
  return <iframe title="Vista del mail" sandbox="allow-popups" srcDoc={html.replace(/<head\b[^>]*>/i, '$&<base target="_blank">')} className={cn('w-full bg-white border border-border rounded-md', className)} />
}

export function Vacio({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="bg-card border border-border rounded-lg p-10 text-center">
      <p className="text-sm font-medium">{titulo}</p>
      <p className="text-xs text-muted-foreground mt-1">{texto}</p>
    </div>
  )
}

export function Cargando() {
  return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />)}</div>
}

export function Campo({ label, ayuda, children }: { label: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>
      {children}
      {ayuda && <span className="block text-xs text-muted-foreground mt-1">{ayuda}</span>}
    </label>
  )
}

export function Confirmar({ titulo, texto, boton, ocupado, onSi, onNo }: {
  titulo: string; texto: string; boton: string; ocupado?: boolean; onSi: () => void; onNo: () => void
}) {
  return (
    <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" onClick={onNo}>
      <div role="alertdialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()} className="bg-card w-full max-w-sm rounded-xl border border-border shadow-xl p-5">
        <h2 className="text-base font-semibold">{titulo}</h2>
        <p className="text-sm text-muted-foreground mt-2">{texto}</p>
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" className={botonSecundario} disabled={ocupado} onClick={onNo}>Volver</button>
          <button type="button" className={cn(botonPrimario, 'bg-destructive text-destructive-foreground hover:bg-destructive/90')} disabled={ocupado} onClick={onSi}>{boton}</button>
        </div>
      </div>
    </div>
  )
}

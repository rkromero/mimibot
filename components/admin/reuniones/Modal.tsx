'use client'

import { useEffect } from 'react'
import { X } from 'lucide-react'

type Props = { titulo: string; onClose: () => void; children: React.ReactNode; acciones: React.ReactNode }

/** Pantalla completa en el celular, centrado en la compu. */
export default function Modal({ titulo, onClose, children, acciones }: Props) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex flex-col md:bg-black/50 md:items-center md:justify-center">
      <div className="absolute inset-0 hidden md:block" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={titulo}
        className="relative flex flex-col h-full w-full bg-card md:h-auto md:max-h-[90vh] md:max-w-md md:rounded-lg md:border md:border-border md:shadow-xl overflow-hidden">
        <div className="flex items-center gap-3 p-4 border-b border-border shrink-0">
          <h2 className="flex-1 text-base md:text-sm font-semibold text-foreground">{titulo}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-muted-foreground hover:text-foreground">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">{children}</div>
        <div className="p-4 border-t border-border shrink-0 flex justify-end gap-2">{acciones}</div>
      </div>
    </div>
  )
}

export const campoCls =
  'w-full px-3 py-2 text-sm rounded-md border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring'
export const botonCls =
  'px-3 py-1.5 text-sm rounded-md border border-border hover:bg-accent transition-colors disabled:opacity-50'
export const botonPrincipalCls =
  'px-3 py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50'

/** POST: devuelve `data`, o falla con el mensaje de error del servidor. */
export async function enviar<T = unknown>(url: string, cuerpo: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
  const json = await res.json().catch(() => ({})) as { data?: T; error?: string }
  if (res.ok) return json.data as T
  throw new Error(json.error ?? 'No se pudo completar. Probá de nuevo.')
}

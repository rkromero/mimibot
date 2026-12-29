import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { autorCita, resumenCita } from '@/lib/inbox/cita'
import type { MessageWithAttachments } from '@/types/db'

/**
 * Recuadro con el mensaje citado, adentro de la burbuja que lo cita. `citado`
 * es null cuando el original no está en el sistema (p. ej. es anterior).
 */
export function CitaEnMensaje({
  citado,
  isOutbound,
  onIr,
}: {
  citado: MessageWithAttachments | null
  isOutbound: boolean
  onIr: () => void
}) {
  const clase = cn(
    'block w-full text-left mb-1.5 px-2 py-1 rounded border-l-2 text-xs',
    isOutbound ? 'bg-white/15 border-white/70' : 'bg-black/5 dark:bg-white/10 border-primary',
  )
  if (!citado) return <span className={cn(clase, 'italic opacity-80')}>Mensaje citado no disponible</span>
  return (
    <button type="button" onClick={onIr} className={clase} title="Ir al mensaje citado">
      <span className="block font-semibold">{autorCita(citado)}</span>
      <span className="line-clamp-2 break-words opacity-90">{resumenCita(citado)}</span>
    </button>
  )
}

/** Barra arriba del cuadro de texto con el mensaje que se está por citar. */
export function CitaPreview({ mensaje, onQuitar }: { mensaje: MessageWithAttachments; onQuitar: () => void }) {
  return (
    <div className="mx-3 mt-2 flex items-start gap-2 rounded-md border-l-2 border-primary bg-accent/50 px-2 py-1.5">
      <div className="flex-1 min-w-0 text-xs">
        <p className="font-semibold text-foreground">Respondiendo a {autorCita(mensaje)}</p>
        <p className="truncate text-muted-foreground">{resumenCita(mensaje)}</p>
      </div>
      <button
        type="button"
        onClick={onQuitar}
        className="shrink-0 p-1 text-muted-foreground hover:text-foreground"
        aria-label="Quitar cita"
        title="Quitar cita"
      >
        <X size={14} />
      </button>
    </div>
  )
}

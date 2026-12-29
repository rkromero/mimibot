import { UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'

type Props = {
  /** Nombre del vendedor/agente asignado; null = sin asignar */
  nombre: string | null | undefined
  /** Color de avatar del asignado (users.avatarColor) */
  color?: string | null
  className?: string
}

/**
 * Chip "a quién está asignado" para conversaciones y leads. Muestra el
 * nombre del asignado con su color, o "Sin asignar" en ámbar para que salte.
 */
export default function AsignadoChip({ nombre, color, className }: Props) {
  if (!nombre) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11.5px] font-medium shrink-0',
          'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
          className,
        )}
        title="Sin asignar"
      >
        <UserRound size={10} />
        Sin asignar
      </span>
    )
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11.5px] font-medium shrink-0 max-w-[120px]',
        'bg-muted text-foreground',
        className,
      )}
      title={`Asignado a ${nombre}`}
    >
      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color ?? '#6b7280' }} />
      <span className="truncate">{nombre}</span>
    </span>
  )
}

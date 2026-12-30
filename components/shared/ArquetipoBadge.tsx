import { cn } from '@/lib/utils'
import { arquetipoDeCampos } from '@/lib/leads/arquetipo'

type Props = { campos: unknown; className?: string }

/** Tipo de cliente que el sistema identificó al salir la propuesta (o el elegido a mano). */
export default function ArquetipoBadge({ campos, className }: Props) {
  const a = arquetipoDeCampos(campos)
  if (!a) return null
  return (
    <span
      title={a.motivo ?? undefined}
      className={cn(
        'inline-flex self-start whitespace-nowrap px-1.5 py-0.5 rounded text-[12.65px] font-medium',
        a.codigo === 'sin_definir'
          ? 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
          : 'bg-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900',
        className,
      )}
    >
      {a.codigo === 'sin_definir' ? 'Arquetipo sin definir' : a.nombre}
    </span>
  )
}

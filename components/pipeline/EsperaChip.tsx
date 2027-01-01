import { cn } from '@/lib/utils'
import { esperaDelLead, type EsperaLead } from '@/lib/leads/espera'

const COLOR: Record<NonNullable<EsperaLead>['tipo'], string> = {
  responder: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  frenado: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  bot: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
}

/** En qué está la charla: rojo espera respuesta, amarillo frenado, gris el bot. */
export default function EsperaChip({ lead, className }: { lead: Parameters<typeof esperaDelLead>[0]; className?: string }) {
  const espera = esperaDelLead(lead)
  if (!espera) return null
  return (
    <span className={cn('inline-flex w-fit items-center rounded px-1.5 py-0.5 text-xs font-medium', COLOR[espera.tipo], className)}>
      {espera.texto}
    </span>
  )
}

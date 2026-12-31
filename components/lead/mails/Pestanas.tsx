'use client'

import { cn } from '@/lib/utils'
import { useMailsLead } from './comun'

/** Dos pestañas: lo de siempre y "Mails", con la cantidad de mails de la persona. */
export default function Pestanas({ leadId, primera, enMails, onCambio, className }: {
  leadId: string; primera: string; enMails: boolean; onCambio: (enMails: boolean) => void; className?: string
}) {
  const total = useMailsLead(leadId).data?.total ?? 0
  return (
    <div role="tablist" className={cn('flex gap-5 self-stretch', className)}>
      {[primera, 'Mails'].map((texto, i) => {
        const activa = enMails === (i === 1)
        return (
          <button key={texto} type="button" role="tab" aria-selected={activa} onClick={() => onCambio(i === 1)}
            className={cn('flex items-center gap-1.5 whitespace-nowrap border-b-2 text-sm font-medium', activa ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {texto}
            {i === 1 && total > 0 && <span className={cn('rounded-full px-1.5 text-[11px] font-semibold', activa ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{total}</span>}
          </button>
        )
      })}
    </div>
  )
}

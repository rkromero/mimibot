'use client'

import { cn } from '@/lib/utils'
import { useMailsLead } from './comun'

/** Pestañas de la ficha; la de clave "mails" lleva la cantidad de mails de la persona. */
export default function Pestanas<T extends string>({ leadId, opciones, activa: actual, onCambio, className }: {
  leadId: string; opciones: [T, string][]; activa: T; onCambio: (clave: T) => void; className?: string
}) {
  const total = useMailsLead(leadId).data?.total ?? 0
  return (
    <div role="tablist" className={cn('flex gap-5 self-stretch', className)}>
      {opciones.map(([clave, texto]) => {
        const activa = clave === actual
        return (
          <button key={clave} type="button" role="tab" aria-selected={activa} onClick={() => onCambio(clave)}
            className={cn('flex items-center gap-1.5 whitespace-nowrap border-b-2 text-sm font-medium', activa ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {texto}
            {clave === 'mails' && total > 0 && <span className={cn('rounded-full px-1.5 text-[11px] font-semibold', activa ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{total}</span>}
          </button>
        )
      })}
    </div>
  )
}

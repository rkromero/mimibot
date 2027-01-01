/** Qué hacer con el lead, para no mostrar ocho botones iguales: uno destacado y el resto en "Más acciones". */
import { esperaAvisoMuestra, type EstadoAvisoMuestra } from './muestra-aviso'

export type AccionLead = 'avisar-muestra' | 'pedido' | 'muestra' | 'recordar' | 'cotizar'

type Datos = EstadoAvisoMuestra & {
  isOpen: boolean
  stage?: { slug: string } | null
  recordatorioAt: string | null
}

/** La acción que corresponde a la etapa. Null en los cerrados: no hay nada que empujar. */
export function accionPrincipal(lead: Datos): AccionLead | null {
  if (esperaAvisoMuestra(lead)) return 'avisar-muestra'
  if (!lead.isOpen) return null
  switch (lead.stage?.slug) {
    case 'pedido-a-cargar':
    case 'muestra-enviada':
      return 'pedido'
    case 'propuesta':
      return 'muestra'
    case 'agendar-llamada':
      return 'recordar'
    default:
      return 'cotizar'
  }
}

/** Mismo aspecto para todos los botones de la ficha; la destacada va en rojo. */
export function claseAccion(principal?: boolean): string {
  return [
    'inline-flex w-full items-center justify-center gap-2 rounded-md px-3 h-11 md:h-9 text-sm font-medium transition-colors disabled:opacity-50',
    principal ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-border text-foreground hover:bg-accent',
  ].join(' ')
}

import { esperaAvisoMuestra } from './muestra-aviso'
import { TAG_NUEVO_PEDIDO } from './tag-nombres'

type Datos = {
  isOpen: boolean
  recordatorioAt: string | null
  recordatorioNota: string | null
  muestraEntregadaAt: Date | string | null
  muestraAvisadaAt: Date | string | null
  tags: { name: string }[]
}

/** Lo que ya está anotado para hacer con el lead, de lo más urgente a lo menos. Null si no hay nada. */
export function queSigue(lead: Datos): { tipo: 'pedido' | 'muestra' | 'llamada'; texto: string } | null {
  if (!lead.isOpen) return null
  if (lead.tags.some((t) => t.name === TAG_NUEVO_PEDIDO)) return { tipo: 'pedido', texto: 'Cargar el pedido' }
  if (esperaAvisoMuestra(lead)) return { tipo: 'muestra', texto: 'Avisar que salió la muestra' }
  if (lead.recordatorioAt) return { tipo: 'llamada', texto: lead.recordatorioNota || 'Llamar' }
  return null
}

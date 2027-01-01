import type { RecordatorioHoy } from '@/lib/leads/recordatorio'
import type { MuestraPendienteAviso } from '@/lib/leads/muestra-aviso'

/** Lo que hay que atender hoy. `mio` es lo propio más lo que no tiene a nadie asignado (solo admin). */
export type AlcanceHoy = 'mio' | 'equipo'

/** Alguien que escribió y todavía no tuvo respuesta. */
export type EsperaHoy = {
  conversationId: string
  leadId: string | null
  clienteId: string | null
  nombre: string
  mensaje: string
  /** ISO: cuándo escribió */
  desde: string
  asignadoNombre: string | null
}
/** Propuesta enviada que se vence en los próximos días y sigue sin cerrarse. */
export type PropuestaHoy = {
  leadId: string
  nombre: string
  monto: number | null
  vigenteHasta: string
  asignadoNombre: string | null
}
export type ReunionHoy = { uri: string; nombre: string; inicio: string; meet: string | null; leadId: string | null }

export type DatosHoy = {
  esperan: EsperaHoy[]
  llamar: RecordatorioHoy[]
  muestras: MuestraPendienteAviso[]
  propuestas: PropuestaHoy[]
  reuniones: ReunionHoy[]
  /** Total de cosas para hacer, para la burbuja del menú */
  total: number
}

/** WhatsApp deja contestar libremente hasta 24 horas después del último mensaje. */
const VENTANA = 24 * 60 * 60_000

/**
 * Primero los que todavía se pueden contestar libremente, del que espera hace
 * más tiempo al más nuevo (es el que antes se cierra). Después el resto, del
 * más reciente al más viejo.
 */
export function ordenarEsperas<T extends { desde: string }>(esperas: T[], ahora = new Date()): T[] {
  const limite = ahora.getTime() - VENTANA
  const t = (e: T) => Date.parse(e.desde)
  return [...esperas].sort((a, b) => {
    const abiertaA = t(a) >= limite
    const abiertaB = t(b) >= limite
    if (abiertaA !== abiertaB) return abiertaA ? -1 : 1
    return abiertaA ? t(a) - t(b) : t(b) - t(a)
  })
}

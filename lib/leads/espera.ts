/**
 * En qué está la charla de un lead, para el color de la tarjeta: rojo si el
 * cliente espera respuesta, amarillo si hace días que nadie le habla, gris si
 * la lleva el bot.
 */
import { esAcuseDeRecibo } from '@/lib/followup/propuesta-vista'

export type EsperaLead =
  | { tipo: 'responder' | 'frenado' | 'bot'; texto: string }
  | null

/** Días sin hablar para marcarlo como frenado. */
export const DIAS_FRENADO = 3
/** El bot contesta en segundos: si pasó esto y no contestó, lo tiene que hacer una persona. */
export const MINUTOS_MARGEN_BOT = 30

const MINUTO = 60_000
const DIA = 24 * 60 * MINUTO

type Datos = {
  isOpen: boolean
  botEnabled: boolean
  createdAt: Date | string
  lastMessage: { body: string | null; direction: string; sentAt: Date | string } | null
}

export function haceCuanto(ms: number): string {
  const min = Math.max(1, Math.floor(ms / MINUTO))
  if (min < 60) return `${min} min`
  const horas = Math.floor(min / 60)
  if (horas < 24) return `${horas} h`
  const dias = Math.floor(horas / 24)
  return dias === 1 ? '1 día' : `${dias} días`
}

export function esperaDelLead(lead: Datos, ahora: Date = new Date()): EsperaLead {
  if (!lead.isOpen) return null
  const ultimo = lead.lastMessage
  const ms = ahora.getTime() - new Date(ultimo?.sentAt ?? lead.createdAt).getTime()

  const pideRespuesta = ultimo?.direction === 'inbound' && !esAcuseDeRecibo(ultimo.body)
  if (pideRespuesta && (!lead.botEnabled || ms > MINUTOS_MARGEN_BOT * MINUTO)) {
    return { tipo: 'responder', texto: `Espera respuesta hace ${haceCuanto(ms)}` }
  }
  if (ms >= DIAS_FRENADO * DIA) return { tipo: 'frenado', texto: `${haceCuanto(ms)} sin contacto` }
  if (lead.botEnabled) return { tipo: 'bot', texto: 'Lo atiende el bot' }
  return null
}

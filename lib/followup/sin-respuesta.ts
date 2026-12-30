/**
 * Alerta "el cliente escribió y nadie le contestó": reglas puras.
 *
 * El problema más repetido en el historial de conversaciones: el bot deriva
 * ("te contacta un asesor") o se corre porque habló un vendedor, y el cliente
 * queda horas o semanas esperando. Después salía el "último intento" y el lead
 * se cerraba como "sin respuesta" cuando el que no respondía éramos nosotros.
 *
 * Cuenta como respuesta nuestra un texto, audio, imagen o documento del
 * vendedor o del bot. Las plantillas (seguimientos automáticos, envíos
 * masivos, último seguimiento) y las notas internas NO cuentan: no contestan
 * lo que preguntó. Lo que toca la base está en `sin-respuesta.engine.ts`.
 */
import { esAcuseDeRecibo } from './propuesta-vista'
import { esRespuestaAutomatica } from './ultimo-seguimiento'

const HORA_MS = 60 * 60 * 1000

/** Primer aviso al vendedor asignado. */
export const HORAS_AVISO_SIN_RESPUESTA = 3
/** Segundo aviso (al asignado y a admins / gerentes). */
export const HORAS_URGENTE_SIN_RESPUESTA = 24
/** Más viejo que esto ya no se avisa (lead abandonado, lo resuelve el cierre). */
export const DIAS_MAX_SIN_RESPUESTA = 14

export type NivelSinRespuesta = 'aviso' | 'urgente'

export type MensajeParaRespuesta = {
  senderType: string
  contentType: string
  direction: string
  body: string | null
  sentAt: Date
}

/** ¿Este mensaje saliente contesta al cliente? */
export function esRespuestaNuestra(m: Pick<MensajeParaRespuesta, 'senderType' | 'contentType' | 'direction'>): boolean {
  if (m.direction !== 'outbound') return false
  if (m.contentType === 'template' || m.contentType === 'internal_note') return false
  return m.senderType === 'agent' || m.senderType === 'bot'
}

/**
 * El mensaje del cliente que sigue sin respuesta, o null. Se mira desde el
 * final: si lo último que importa es nuestro, no hay nada pendiente. Un
 * "gracias" / "dale" o una respuesta automática de negocio al final no piden
 * respuesta; en ese caso se mira si quedó algo anterior sin contestar.
 */
export function mensajeClienteSinRespuesta(
  mensajes: ReadonlyArray<MensajeParaRespuesta>,
  frasesAutomaticas: ReadonlyArray<string> = [],
): MensajeParaRespuesta | null {
  const orden = [...mensajes].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
  let pendiente: MensajeParaRespuesta | null = null
  for (const m of orden) {
    if (esRespuestaNuestra(m)) {
      pendiente = null
      continue
    }
    if (m.direction !== 'inbound') continue
    const texto = m.contentType === 'text' ? m.body : null
    if (m.contentType === 'text' && (esAcuseDeRecibo(texto) || esRespuestaAutomatica(texto, frasesAutomaticas))) continue
    // El primero de la tanda sin contestar marca desde cuándo espera
    if (!pendiente) pendiente = m
  }
  return pendiente
}

/**
 * Si lo último de la charla es una plantilla nuestra, devuelve el último
 * mensaje del cliente anterior a ella; null si el cliente tiene la última
 * palabra. La plantilla no contesta lo que preguntó, pero alcanza para que el
 * vendedor decida: el último seguimiento avisa en lugar de bloquear.
 */
export function ultimoMensajeAntesDePlantilla(mensajes: ReadonlyArray<MensajeParaRespuesta>): MensajeParaRespuesta | null {
  const orden = [...mensajes].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
  let ultimoCliente: MensajeParaRespuesta | null = null
  let hayPlantilla = false
  for (const m of orden) {
    if (m.direction === 'inbound') {
      ultimoCliente = m
      hayPlantilla = false
    } else if (m.contentType === 'template') {
      hayPlantilla = true
    }
  }
  return hayPlantilla ? ultimoCliente : null
}

/** Aviso del modal de último seguimiento cuando después del cliente solo salió una plantilla. */
export function textoAvisoSoloPlantilla(ultimo: Pick<MensajeParaRespuesta, 'contentType' | 'body'>): string {
  const b = ultimo.contentType === 'text' ? (ultimo.body?.replace(/\s+/g, ' ').trim() ?? '') : ''
  const que = b ? `"${b.slice(0, 120)}${b.length > 120 ? '…' : ''}"` : 'un archivo o audio'
  return `Lo último que mandó el cliente fue ${que} y después solo le salió una plantilla. Si quedó algo sin contestar, respondele antes; si no, podés mandarlo igual.`
}

/** Qué aviso corresponde según cuánto hace que espera (null = todavía nada o ya es muy viejo). */
export function nivelSinRespuesta(esperaDesde: Date, ahora: Date = new Date()): NivelSinRespuesta | null {
  const horas = (ahora.getTime() - esperaDesde.getTime()) / HORA_MS
  if (horas > DIAS_MAX_SIN_RESPUESTA * 24) return null
  if (horas >= HORAS_URGENTE_SIN_RESPUESTA) return 'urgente'
  if (horas >= HORAS_AVISO_SIN_RESPUESTA) return 'aviso'
  return null
}

/** Texto de la nota interna del aviso. */
export function textoAvisoSinRespuesta(nivel: NivelSinRespuesta, horas: number, botPrendido: boolean): string {
  const tiempo = horas >= 48 ? `${Math.floor(horas / 24)} días` : `${Math.floor(horas)} hs`
  const base = `El cliente escribió hace ${tiempo} y nadie le respondió.`
  const bot = botPrendido ? ' El bot figura prendido pero no contestó: revisá la charla.' : ' El bot está apagado para este lead: contestale vos.'
  return nivel === 'urgente' ? `URGENTE: ${base}${bot}` : `${base}${bot}`
}

/**
 * Qué tiene que hacer el agente según el error de Meta. Para los límites de
 * Meta (marketing) reenviar la misma plantilla vuelve a fallar, así que no se
 * sugiere reenviar.
 */
export function queHacerMensajeNoEntregado(waError: string | null): string {
  const e = waError ?? ''
  if (/ecosystem engagement|131049/i.test(e)) {
    return 'Es un límite de Meta: a quien recibió varias plantillas de marketing sin responder le corta las siguientes por un tiempo. ' +
      'No la reenvíes hoy, va a volver a fallar. Probá en uno o dos días con una plantilla de utilidad (por ejemplo "seguimiento_comun") o esperá a que el cliente escriba.'
  }
  if (/part of an experiment|130472/i.test(e)) {
    return 'Meta tiene a este número en un experimento y no le entrega plantillas de marketing. ' +
      'Usá una plantilla de utilidad (por ejemplo "seguimiento_comun") o esperá a que el cliente escriba.'
  }
  if (/undeliverable|131026/i.test(e)) {
    return 'Suele ser un número mal cargado o sin WhatsApp: revisá el teléfono del lead antes de reintentar.'
  }
  return 'Los seguimientos automáticos lo dan por recibido: reenvialo o escribile a mano.'
}

/** Nombre corto de lo que no llegó, para la nota. */
export function descripcionMensajeNoEntregado(contentType: string, body: string | null): string {
  const b = body?.trim() ?? ''
  if (/^Propuesta PROP-/i.test(b)) return `la propuesta ${b.replace(/^Propuesta\s*/i, '')}`
  if (contentType === 'template') return `la plantilla "${b.slice(0, 60)}${b.length > 60 ? '…' : ''}"`
  if (contentType === 'document') return `el documento "${b.slice(0, 60)}"`
  if (contentType === 'image' || contentType === 'video' || contentType === 'audio') return 'el archivo adjunto'
  return `el mensaje "${b.slice(0, 60)}${b.length > 60 ? '…' : ''}"`
}

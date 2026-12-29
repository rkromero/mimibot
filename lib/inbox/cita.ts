/**
 * Citar mensajes en el chat: qué mensajes se pueden citar, cómo se resumen y
 * el evento con el que la lista (ChatFeed) le avisa al cuadro (ChatComposer).
 */
import type { MessageWithAttachments } from '@/types/db'

type MensajeResumible = Pick<MessageWithAttachments, 'contentType' | 'body'>

const ETIQUETA: Record<string, string> = {
  image: 'Imagen',
  audio: 'Audio',
  video: 'Video',
  document: 'Documento',
  template: 'Plantilla',
}

const MAX_RESUMEN = 160

/** Texto corto del mensaje citado; en los archivos sin texto, el tipo. */
export function resumenCita(msg: MensajeResumible): string {
  const texto = msg.body?.replace(/\s+/g, ' ').trim() ?? ''
  const etiqueta = ETIQUETA[msg.contentType]
  if (!texto) return etiqueta ?? 'Mensaje'
  const corto = texto.length > MAX_RESUMEN ? `${texto.slice(0, MAX_RESUMEN)}…` : texto
  return etiqueta && msg.contentType !== 'template' ? `${etiqueta}: ${corto}` : corto
}

export function autorCita(msg: Pick<MessageWithAttachments, 'direction' | 'senderType' | 'sender'>): string {
  if (msg.direction === 'inbound') return 'Contacto'
  if (msg.sender?.name) return msg.sender.name
  return msg.senderType === 'bot' ? 'Bot' : 'Nosotros'
}

/** Solo lo que pasó por WhatsApp: ni notas internas ni envíos sin salir o fallidos. */
export function sePuedeCitar(msg: Pick<MessageWithAttachments, 'contentType' | 'waMessageId' | 'waStatus'>): boolean {
  return msg.contentType !== 'internal_note' && !!msg.waMessageId && msg.waStatus !== 'failed'
}

// ─── Evento lista → cuadro de texto ──────────────────────────────────────────

const EVENTO_CITAR = 'alipro:chat-citar'

export function emitirCitar(mensaje: MessageWithAttachments): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<MessageWithAttachments>(EVENTO_CITAR, { detail: mensaje }))
}

/** Devuelve la función para desuscribirse. */
export function suscribirCitar(
  conversationId: string,
  handler: (mensaje: MessageWithAttachments) => void,
): () => void {
  if (typeof window === 'undefined') return () => {}
  const listener = (ev: Event) => {
    const mensaje = (ev as CustomEvent<MessageWithAttachments>).detail
    if (mensaje?.conversationId === conversationId) handler(mensaje)
  }
  window.addEventListener(EVENTO_CITAR, listener)
  return () => window.removeEventListener(EVENTO_CITAR, listener)
}

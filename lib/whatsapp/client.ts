import { db } from '@/db'
import { ValidationError } from '@/lib/errors'
import { problemaTelefonoArgentino, toWhatsappDigits } from './phone'

/**
 * Número tal cual lo espera Meta en `to`. Hay conversaciones guardadas con el
 * 15 adentro, un 9 de más o espacios: se normalizan acá. Si es un celular
 * argentino incompleto se frena antes de Meta, que lo acepta igual y después
 * lo rechaza como "Message undeliverable".
 */
function destinoWhatsapp(to: string): string {
  const conMas = to.trim().startsWith('+') ? to.trim() : `+${to.trim()}`
  const problema = problemaTelefonoArgentino(conMas)
  if (problema) throw new ValidationError(problema)
  return toWhatsappDigits(conMas) || to
}

const WA_API_VERSION = 'v21.0'
const WA_API_BASE = `https://graph.facebook.com/${WA_API_VERSION}`

async function getConfig() {
  const cfg = await db.query.whatsappConfig.findFirst()

  const phoneNumberId = (cfg?.isConfigured && cfg.phoneNumberId) || process.env['WA_PHONE_NUMBER_ID']
  const accessToken = (cfg?.isConfigured && cfg.accessToken) || process.env['WA_ACCESS_TOKEN']

  if (!phoneNumberId || !accessToken) {
    throw new Error('WhatsApp no está configurado. Completá la configuración en Ajustes → WhatsApp.')
  }
  return { phoneNumberId, accessToken }
}

export async function getWaSecrets(): Promise<{ appSecret: string; verifyToken: string }> {
  const cfg = await db.query.whatsappConfig.findFirst()
  return {
    appSecret: (cfg?.isConfigured && cfg.appSecret) || process.env['WA_APP_SECRET'] || '',
    verifyToken: (cfg?.isConfigured && cfg.verifyToken) || process.env['WA_VERIFY_TOKEN'] || '',
  }
}

async function waFetch(path: string, options: RequestInit): Promise<unknown> {
  const { accessToken } = await getConfig()
  const res = await fetch(`${WA_API_BASE}${path}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  })

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`WhatsApp API error ${res.status}: ${body}`)
  }

  return res.json()
}

/** Parte del payload que hace que el mensaje salga citando a otro (por su wamid). */
function contextoCita(citaWaId?: string) {
  return citaWaId ? { context: { message_id: citaWaId } } : {}
}

export async function sendTextMessage(to: string, body: string, citaWaId?: string): Promise<string> {
  to = destinoWhatsapp(to)
  const { phoneNumberId } = await getConfig()
  const data = await waFetch(`/${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      ...contextoCita(citaWaId),
      type: 'text',
      text: { body, preview_url: false },
    }),
  }) as { messages: Array<{ id: string }> }

  return data.messages[0]!.id
}

export type TemplateParameter =
  | { type: 'text'; text: string }
  | { type: 'image'; image: { id: string } }
  | { type: 'document'; document: { id: string; filename?: string } }
  | { type: 'video'; video: { id: string } }

export type TemplateComponent = {
  type: 'body' | 'header'
  parameters: TemplateParameter[]
}

/** Formato del encabezado de una plantilla con archivo (como lo define Meta). */
export type TemplateHeaderMediaFormat = 'IMAGE' | 'DOCUMENT' | 'VIDEO'

export function buildBodyComponents(values: string[]): TemplateComponent[] | undefined {
  if (values.length === 0) return undefined
  return [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }]
}

/**
 * Componente de encabezado con un archivo ya subido a Meta (`mediaId`). El
 * formato tiene que coincidir con el que se declaró al crear la plantilla.
 */
export function buildHeaderMediaComponent(
  format: TemplateHeaderMediaFormat,
  mediaId: string,
  filename?: string,
): TemplateComponent {
  switch (format) {
    case 'IMAGE':
      return { type: 'header', parameters: [{ type: 'image', image: { id: mediaId } }] }
    case 'VIDEO':
      return { type: 'header', parameters: [{ type: 'video', video: { id: mediaId } }] }
    case 'DOCUMENT':
      return {
        type: 'header',
        parameters: [{ type: 'document', document: { id: mediaId, ...(filename ? { filename } : {}) } }],
      }
  }
}

export async function sendTemplateMessage(
  to: string,
  templateName: string,
  language: string,
  components?: TemplateComponent[],
): Promise<string> {
  to = destinoWhatsapp(to)
  const { phoneNumberId } = await getConfig()
  const data = await waFetch(`/${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: language },
        ...(components?.length ? { components } : {}),
      },
    }),
  }) as { messages: Array<{ id: string }> }

  return data.messages[0]!.id
}

export async function sendMediaMessage(
  to: string,
  mediaId: string,
  mediaType: 'image' | 'audio' | 'video' | 'document',
  caption?: string,
  citaWaId?: string,
): Promise<string> {
  to = destinoWhatsapp(to)
  const { phoneNumberId } = await getConfig()

  const mediaPayload: Record<string, unknown> = { id: mediaId }
  if (caption && (mediaType === 'image' || mediaType === 'video' || mediaType === 'document')) {
    mediaPayload['caption'] = caption
  }

  const data = await waFetch(`/${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      ...contextoCita(citaWaId),
      type: mediaType,
      [mediaType]: mediaPayload,
    }),
  }) as { messages: Array<{ id: string }> }

  return data.messages[0]!.id
}

export type InteractiveButton = { id: string; title: string }

export async function sendInteractiveButtons(
  to: string,
  body: string,
  buttons: InteractiveButton[],
): Promise<string> {
  to = destinoWhatsapp(to)
  const { phoneNumberId } = await getConfig()
  const data = await waFetch(`/${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title.slice(0, 20) },
          })),
        },
      },
    }),
  }) as { messages: Array<{ id: string }> }
  return data.messages[0]!.id
}

export type InteractiveRow = { id: string; title: string; description?: string }
export type InteractiveSection = { title: string; rows: InteractiveRow[] }

export async function sendInteractiveList(
  to: string,
  body: string,
  sections: InteractiveSection[],
): Promise<string> {
  to = destinoWhatsapp(to)
  const { phoneNumberId } = await getConfig()
  const data = await waFetch(`/${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: body },
        action: {
          button: 'Ver opciones',
          sections: sections.map((s) => ({
            title: s.title.slice(0, 24),
            rows: s.rows.slice(0, 10).map((r) => ({
              id: r.id,
              title: r.title.slice(0, 24),
              ...(r.description ? { description: r.description.slice(0, 72) } : {}),
            })),
          })),
        },
      },
    }),
  }) as { messages: Array<{ id: string }> }
  return data.messages[0]!.id
}

export async function uploadMediaToMeta(
  buffer: Buffer,
  mimeType: string,
  filename: string,
): Promise<string> {
  const { phoneNumberId, accessToken } = await getConfig()

  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', mimeType)
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename)

  const res = await fetch(`${WA_API_BASE}/${phoneNumberId}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  })

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Upload media Meta error ${res.status}: ${body}`)
  }

  const data = await res.json() as { id: string }
  return data.id
}

export async function downloadMediaFromMeta(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const { accessToken } = await getConfig()

  const metaRes = await fetch(`${WA_API_BASE}/${mediaId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!metaRes.ok) throw new Error(`No se pudo obtener metadata del media ${mediaId}`)
  const meta = await metaRes.json() as { url: string; mime_type: string }

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!fileRes.ok) throw new Error(`No se pudo descargar el media ${mediaId}`)

  const arrayBuffer = await fileRes.arrayBuffer()
  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType: meta.mime_type,
  }
}

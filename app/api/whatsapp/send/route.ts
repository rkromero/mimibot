export const runtime = 'nodejs'

import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { messages, conversations, whatsappConfig, whatsappTemplates } from '@/db/schema'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { sendTextMessage, sendMediaMessage, uploadMediaToMeta, sendTemplateMessage, buildBodyComponents } from '@/lib/whatsapp/client'
import { resolveTemplateVariables, applyTemplateValues } from '@/lib/whatsapp/variables'
import { resolverConversacionParaEnvio, variablesParaChat } from '@/lib/whatsapp/apertura'
import { resolverCita } from '@/lib/whatsapp/cita'
import { persistOutboundMedia } from '@/lib/whatsapp/media'
import { waMediaType, contentTypeFromExt } from '@/lib/whatsapp/mime'
import { adaptarImagenParaMeta } from '@/lib/whatsapp/imagen-meta'
import { toApiError, ValidationError } from '@/lib/errors'
import { estaDentroDe24h } from '@/lib/whatsapp/ventana'
import { esPlantillaUltimoSeguimiento, enviarUltimoSeguimiento } from '@/lib/followup/engine'
import type { Session } from 'next-auth'

type SessionUser = Session['user']

const sendTextSchema = z.object({
  conversationId: z.string().uuid(),
  // leadId kept as optional for backwards compatibility with existing clients
  leadId: z.string().uuid().optional(),
  /** Texto libre. Opcional cuando se manda una plantilla (ventana cerrada). */
  body: z.string().max(4096).optional().default(''),
  /** Plantilla elegida en el chat para abrir la conversación; si falta, se usa la de Ajustes → WhatsApp. */
  templateName: z.string().max(200).optional(),
  templateLang: z.string().max(20).optional(),
  /** Id (nuestro) del mensaje que se cita al responder */
  replyToMessageId: z.string().uuid().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const contentType = req.headers.get('content-type') ?? ''

    // `await` adentro del try: si se devuelve la promesa sin esperar, un error
    // del handler (validación, acceso, Meta) no pasa por el catch y sale como 500
    if (contentType.includes('multipart/form-data')) {
      return await handleMediaSend(req, session.user)
    }

    return await handleTextSend(req, session.user)
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

async function handleTextSend(req: NextRequest, user: SessionUser) {
  const body: unknown = await req.json()
  const parsed = sendTextSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
  }

  const { conversationId, body: text, templateName: elegidaName, templateLang: elegidaLang, replyToMessageId } = parsed.data
  const { waContactPhone, contactName, productoInteres } = await resolverConversacionParaEnvio(user, conversationId)

  const dentro24h = await estaDentroDe24h(conversationId)

  if (!dentro24h) {
    // Plantilla elegida en el chat, o la de apertura configurada en Ajustes → WhatsApp
    let templateName = elegidaName ?? null
    let templateLang = elegidaLang ?? 'es'
    if (!templateName) {
      const config = await db.query.whatsappConfig.findFirst({
        columns: { aperturaTemplateName: true, aperturaTemplateLang: true },
      })
      templateName = config?.aperturaTemplateName ?? null
      templateLang = config?.aperturaTemplateLang ?? 'es'
    }

    if (!templateName) {
      return NextResponse.json(
        {
          error: 'Han pasado más de 24h desde el último mensaje del cliente. Elegí una plantilla aprobada en el chat o configurá una de apertura en Sistema → WhatsApp.',
          code: 'WINDOW_CLOSED_NO_TEMPLATE',
        },
        { status: 422 },
      )
    }

    const tmpl = await db.query.whatsappTemplates.findFirst({
      where: and(
        eq(whatsappTemplates.name, templateName),
        eq(whatsappTemplates.language, templateLang),
        eq(whatsappTemplates.status, 'APPROVED'),
      ),
      columns: { bodyText: true, variables: true },
    })

    if (!tmpl) {
      return NextResponse.json(
        {
          error: `La plantilla "${templateName}" (${templateLang}) no está aprobada en la cuenta de WhatsApp actual. Sincronizá los estados en Ajustes → WhatsApp → Plantillas.`,
          code: 'TEMPLATE_NOT_APPROVED',
        },
        { status: 422 },
      )
    }

    // La plantilla de último seguimiento elegida desde el chat hace lo mismo que
    // el botón del panel: manda, deja la nota y programa el cierre a Perdido si
    // no responde. Si no se puede (lead cerrado, ya esperando), el motor lo dice.
    if (await esPlantillaUltimoSeguimiento(templateName, templateLang)) {
      const conv = await db.query.conversations.findFirst({
        where: eq(conversations.id, conversationId),
        columns: { leadId: true },
      })
      if (conv?.leadId) {
        const r = await enviarUltimoSeguimiento(conv.leadId, { id: user.id, name: user.name ?? null })
        return NextResponse.json(
          { data: { body: r.body, cierraEl: r.cierraEl.toISOString() }, sentAsTemplate: true, ultimoSeguimiento: true },
          { status: 201 },
        )
      }
    }

    const varsToUse = variablesParaChat(tmpl.bodyText, tmpl.variables)
    const resolvedValues = resolveTemplateVariables(varsToUse, {
      clienteNombre: contactName,
      vendedorNombre: user.name ?? undefined,
      productoInteres: productoInteres ?? undefined,
    })
    const components = buildBodyComponents(resolvedValues)
    const resolvedBody = applyTemplateValues(tmpl.bodyText, resolvedValues).trim()

    const [msg] = await db
      .insert(messages)
      .values({
        conversationId,
        direction: 'outbound',
        senderType: 'agent',
        senderId: user.id,
        contentType: 'template',
        body: resolvedBody,
        isRead: true,
        sentAt: new Date(),
      })
      .returning()

    let waMessageId: string | null = null
    try {
      waMessageId = await sendTemplateMessage(waContactPhone, templateName, templateLang, components)
    } catch (err) {
      console.error('[send] Error enviando plantilla de apertura:', err)
    }

    if (waMessageId) {
      await db.update(messages).set({ waMessageId }).where(eq(messages.id, msg!.id))
    }

    await db.execute(
      sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversationId}`,
    )

    return NextResponse.json({ data: msg, sentAsTemplate: true }, { status: 201 })
  }

  // Dentro de la ventana de 24h — enviar texto libre
  if (!text.trim()) throw new ValidationError('Escribí un mensaje para enviar')
  const citaWaId = replyToMessageId ? await resolverCita(conversationId, replyToMessageId) : null

  const [msg] = await db
    .insert(messages)
    .values({
      conversationId,
      direction: 'outbound',
      senderType: 'agent',
      senderId: user.id,
      contentType: 'text',
      body: text,
      waContextId: citaWaId,
      isRead: true,
      sentAt: new Date(),
    })
    .returning()

  let waMessageId: string | null = null
  try {
    waMessageId = citaWaId
      ? await sendTextMessage(waContactPhone, text, citaWaId)
      : await sendTextMessage(waContactPhone, text)
  } catch (err) {
    console.error('[send] Error enviando por WhatsApp:', err)
  }

  if (waMessageId) {
    await db.update(messages).set({ waMessageId }).where(eq(messages.id, msg!.id))
  }

  await db.execute(
    sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversationId}`,
  )

  return NextResponse.json({ data: msg }, { status: 201 })
}

async function handleMediaSend(req: NextRequest, user: SessionUser) {
  const formData = await req.formData()
  const file = formData.get('file') as File | null
  const conversationId = formData.get('conversationId') as string | null

  if (!file || !conversationId) {
    throw new ValidationError('file y conversationId son requeridos')
  }

  const { waContactPhone } = await resolverConversacionParaEnvio(user, conversationId)

  const replyTo = formData.get('replyToMessageId')
  if (replyTo !== null && !z.string().uuid().safeParse(replyTo).success) {
    throw new ValidationError('Ese mensaje no se puede citar')
  }
  const citaWaId = replyTo ? await resolverCita(conversationId, String(replyTo)) : null

  // Meta solo acepta JPG/PNG como imagen: WebP, GIF, etc. se convierten a JPG
  // antes de crear el mensaje, así un formato raro no deja una fila fantasma.
  const { buffer, mimeType, filename } = await adaptarImagenParaMeta({
    buffer: Buffer.from(await file.arrayBuffer()),
    mimeType: file.type || contentTypeFromExt(file.name),
    filename: file.name,
  })
  const mediaKind = waMediaType(mimeType)

  const [msg] = await db
    .insert(messages)
    .values({
      conversationId,
      direction: 'outbound',
      senderType: 'agent',
      senderId: user.id,
      contentType: mediaKind,
      waContextId: citaWaId,
      isRead: true,
      sentAt: new Date(),
    })
    .returning()

  const [r2Key, metaMediaId] = await Promise.all([
    persistOutboundMedia({
      buffer,
      messageId: msg!.id,
      conversationId,
      mimeType,
      filename,
    }),
    uploadMediaToMeta(buffer, mimeType, filename),
  ])

  let waMessageId: string | null = null
  try {
    waMessageId = citaWaId
      ? await sendMediaMessage(waContactPhone, metaMediaId, mediaKind, undefined, citaWaId)
      : await sendMediaMessage(waContactPhone, metaMediaId, mediaKind)
  } catch (err) {
    console.error('[send] Error enviando media por WhatsApp:', err)
  }

  if (waMessageId) {
    await db.update(messages).set({ waMessageId }).where(eq(messages.id, msg!.id))
  }

  await db.execute(
    sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversationId}`,
  )

  return NextResponse.json({ data: { ...msg, r2Key } }, { status: 201 })
}

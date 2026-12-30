import { eq, and, lte, gt, isNotNull, isNull, asc, desc, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  leads, conversations, messages, activityLog, contacts, followUpTemplates, followUpConfig,
  whatsappTemplates, propuestas, users, pipelineStages,
} from '@/db/schema'
import { anthropic, BOT_MODEL, BOT_THINKING } from '@/lib/claude/client'
import { withRetry } from '@/lib/claude/retry'
import { sendTextMessage, sendTemplateMessage, buildBodyComponents } from '@/lib/whatsapp/client'
import { plantillaVigente } from '@/lib/whatsapp/reemplazos'
import { publishCrmEvent } from '@/lib/realtime/broker'
import type { TemplateParameter } from '@/types/db'
import { primerNombre, resolveTemplateVariables, applyTemplateValues } from '@/lib/whatsapp/variables'
import { variablesParaChat } from '@/lib/whatsapp/apertura'
import { estaDentroDe24h } from '@/lib/whatsapp/ventana'
import {
  calcularEnvioSeguimientoPropuesta,
  renderMensajeSeguimientoPropuesta,
  motivoParaOmitirSeguimientoPropuesta,
  botApagadoAMano,
  MOTIVO_BOT_APAGADO_A_MANO,
  plantillaDiceAyer,
  diasCalendarioAR,
} from './propuesta'
import { SLUG_ETAPA_PROPUESTA_ENVIADA } from '@/lib/leads/propuesta-enviada'
import {
  REASON_PROPUESTA_VISTA,
  PREGUNTA_PROPUESTA_VISTA,
  calcularPreguntaPropuestaVista,
  motivoParaOmitirPreguntaPropuestaVista,
} from './propuesta-vista'
import { SLUG_ETAPA_MUESTRA_ENVIADA } from '@/lib/leads/muestra-enviada'
import {
  REASON_MUESTRA,
  MUESTRA_SEGUIMIENTO_DIAS_DEFAULT,
  MOTIVO_SIN_PLANTILLA_MUESTRA,
  MUESTRA_SEGUIMIENTO_TEMPLATE_DEFAULT,
  calcularSeguimientoMuestra,
  decidirSeguimientoMuestra,
  limitePosponerMuestra,
} from './muestra'
import {
  calcularPrimerSeguimiento,
  calcularSeguimientoFinal,
  renderMensajeIndagacion,
  MENSAJE_FINAL_DEFAULT,
  MENSAJE_RETOMAR_FALLBACK,
  OFFSET_ARGENTINA_HORAS,
  type HorarioPermitido,
} from './indagacion'
import { generarMensajeRetomar } from '@/lib/claude/bot'
import { MOTIVO_AUTO_DESISTIO, MOTIVO_AUTO_SIN_RESPUESTA, type MotivoPerdida } from '@/lib/leads/motivos-perdida'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { formatFechaHoraAR } from '@/lib/dates'
import {
  REASON_ULTIMO_SEGUIMIENTO,
  ULTIMO_SEGUIMIENTO_HORAS_DEFAULT,
  ULTIMO_SEGUIMIENTO_TEMPLATE_DEFAULT,
  calcularCierreUltimoSeguimiento,
  esRespuestaAutomatica,
} from './ultimo-seguimiento'
import { esPasoCadencia, procesarPasoCadencia, programarCadenciaPropuesta } from './propuesta-cadencia.engine'
import { ultimaPropuestaNoLlego } from './sin-respuesta.engine'
import { mensajeClienteSinRespuesta, textoAvisoSoloPlantilla, ultimoMensajeAntesDePlantilla } from './sin-respuesta'
import { botApagadoPorVendedor } from '@/lib/claude/bot-estado'

/** Plantilla de respaldo del seguimiento de propuesta si en Ajustes no se eligió otra. */
const PROPUESTA_TEMPLATE_DEFAULT = 'seguimiento_propuesta'
/** Misma plantilla sin "ayer": va cuando la propuesta no salió el día anterior. */
export const PROPUESTA_TEMPLATE_SIN_AYER = 'seguimiento_propuesta_sin_ayer'

/** Deja programado el próximo toque de la cadencia post-propuesta (best-effort). */
async function seguirCadenciaPropuesta(leadId: string): Promise<void> {
  try {
    await programarCadenciaPropuesta(leadId, null)
  } catch (err) {
    console.error(`[followup] no se pudo programar la cadencia de propuesta del lead ${leadId}:`, err)
  }
}

const DEFAULT_STALLING_PHRASES = [
  'lo voy a pensar',
  'lo pienso',
  'más adelante',
  'despues te aviso',
  'después te aviso',
  'no sé',
  'no se',
  'capaz',
  'me lo pienso',
  'te aviso',
  'en otro momento',
  'no tengo tiempo',
  'estoy ocupado',
  'luego veo',
  'ya te contacto',
  'dame tiempo',
  'lo consulto',
]

export function detectStalling(message: string, customPhrases: string[]): boolean {
  const lower = message.toLowerCase()
  const all = [...DEFAULT_STALLING_PHRASES, ...customPhrases]
  return all.some((p) => lower.includes(p.toLowerCase()))
}

export async function scheduleFollowUp(
  leadId: string,
  reason: 'no_response' | 'stalling' | 'manual',
  delayMinutes?: number,
): Promise<void> {
  const config = await db.query.followUpConfig.findFirst()
  if (config && !config.isEnabled) return

  const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId) })
  if (!lead || !lead.isOpen) return

  const maxFollowUps = config?.maxFollowUps ?? 3
  if ((lead.followUpCount ?? 0) >= maxFollowUps) return

  const retryHours = (config?.retryHours as number[] | null) ?? [1, 24, 72]
  const attemptIndex = Math.min(lead.followUpCount ?? 0, retryHours.length - 1)

  let delayMs: number
  if (delayMinutes !== undefined) {
    delayMs = delayMinutes * 60 * 1000
  } else if (reason === 'stalling') {
    delayMs = (config?.stallingDelayMinutes ?? 60) * 60 * 1000
  } else {
    delayMs = (retryHours[attemptIndex] ?? 24) * 60 * 60 * 1000
  }

  const nextFollowUpAt = new Date(Date.now() + delayMs)

  await db.update(leads)
    .set({ nextFollowUpAt, followUpStatus: 'pending', followUpReason: reason, updatedAt: new Date() })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_scheduled',
    metadata: { reason, nextFollowUpAt: nextFollowUpAt.toISOString(), delayMinutes: Math.round(delayMs / 60000) },
  })
}

export async function cancelFollowUp(leadId: string): Promise<void> {
  await db.update(leads)
    .set({ nextFollowUpAt: null, followUpStatus: 'cancelled', updatedAt: new Date() })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_cancelled',
    metadata: {},
  })
}

export async function processFollowUps(): Promise<{ processed: number; errors: number }> {
  const config = await db.query.followUpConfig.findFirst()
  // Con los seguimientos automáticos apagados igual se procesan los cierres del
  // botón "Último seguimiento": los disparó una persona a mano.
  const soloManuales = !!config && !config.isEnabled

  const now = new Date()
  const pendingLeads = await db.query.leads.findMany({
    where: and(
      eq(leads.followUpStatus, 'pending'),
      isNotNull(leads.nextFollowUpAt),
      lte(leads.nextFollowUpAt, now),
      eq(leads.isOpen, true),
    ),
  })

  let processed = 0
  let errors = 0

  for (const lead of pendingLeads) {
    if (soloManuales && lead.followUpReason !== REASON_ULTIMO_SEGUIMIENTO) continue
    try {
      await processSingleFollowUp(lead, config ?? null)
      processed++
    } catch (err) {
      console.error(`[followup] Error processing lead ${lead.id}:`, err)
      await db.update(leads)
        .set({ followUpStatus: 'failed', updatedAt: new Date() })
        .where(eq(leads.id, lead.id))
      errors++
    }
  }

  return { processed, errors }
}

async function processSingleFollowUp(
  lead: typeof leads.$inferSelect,
  config: typeof followUpConfig.$inferSelect | null,
): Promise<void> {
  if (lead.followUpReason === REASON_ULTIMO_SEGUIMIENTO) {
    await procesarCierreUltimoSeguimiento(lead, config)
    return
  }
  if (lead.followUpReason === 'propuesta') {
    await procesarSeguimientoPropuesta(lead, config)
    return
  }
  if (lead.followUpReason === REASON_MUESTRA) {
    await procesarSeguimientoMuestra(lead, config)
    return
  }
  if (esPasoCadencia(lead.followUpReason)) {
    await procesarPasoCadencia(lead, config)
    return
  }
  if (lead.followUpReason === REASON_PROPUESTA_VISTA) {
    await procesarPreguntaPropuestaVista(lead)
    return
  }
  if (lead.followUpReason === 'indagacion' || lead.followUpReason === 'indagacion_final' || lead.followUpReason === 'indagacion_cierre') {
    await procesarSeguimientoIndagacion(lead, config)
    return
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, lead.id),
  })
  if (!conversation?.waContactPhone) return

  const contact = await db.query.contacts.findFirst({
    where: eq(contacts.id, lead.contactId),
  })
  if (!contact) return

  const history = await db.query.messages.findMany({
    where: eq(messages.conversationId, conversation.id),
    orderBy: [asc(messages.sentAt)],
  })

  const lastMessage = history.filter((m) => m.direction === 'inbound').at(-1)
  const hoursSinceLast = lastMessage
    ? (Date.now() - lastMessage.sentAt.getTime()) / (1000 * 60 * 60)
    : 999

  const scenario = (lead.followUpReason as 'no_response' | 'stalling' | 'manual') ?? 'no_response'
  const maxFollowUps = config?.maxFollowUps ?? 3
  const retryHours = (config?.retryHours as number[] | null) ?? [1, 24, 72]

  let waMessageId: string
  let messageBody: string

  if (hoursSinceLast >= 24) {
    // Ventana cerrada — debe usar template aprobado de Meta
    const template = await db.query.followUpTemplates.findFirst({
      where: and(
        eq(followUpTemplates.isActive, true),
        eq(followUpTemplates.scenario, scenario),
        eq(followUpTemplates.isDefault, true),
      ),
    }) ?? await db.query.followUpTemplates.findFirst({
      where: eq(followUpTemplates.isActive, true),
    })

    if (!template) {
      throw new Error(`No hay template activo para el escenario "${scenario}". Configurá uno en Ajustes > Seguimiento.`)
    }

    const params = (template.parameters as TemplateParameter[]) ?? []
    const resolvedParams = params.map((p) => ({
      type: 'text' as const,
      text: resolveParam(p, lead, contact),
    }))

    waMessageId = await sendTemplateMessage(
      conversation.waContactPhone,
      template.templateName,
      template.language,
      resolvedParams.length ? [{ type: 'body', parameters: resolvedParams }] : undefined,
    )
    messageBody = template.bodyPreview
  } else {
    // Ventana abierta — Claude genera mensaje contextual
    messageBody = await generateFollowUpMessage(lead, contact, history, scenario)
    waMessageId = await sendTextMessage(conversation.waContactPhone, messageBody)
  }

  // Guardar mensaje en DB
  await db.insert(messages).values({
    conversationId: conversation.id,
    waMessageId,
    direction: 'outbound',
    senderType: 'bot',
    contentType: hoursSinceLast >= 24 ? 'template' : 'text',
    body: messageBody,
    isRead: true,
    sentAt: new Date(),
  })

  await publishCrmEvent({
    type: 'new_message',
    conversationId: conversation.id,
    leadId: lead.id,
    assignedTo: lead.assignedTo ?? null,
    direction: 'outbound',
  })

  const newCount = (lead.followUpCount ?? 0) + 1
  const hasMore = newCount < maxFollowUps

  // Programar siguiente intento si corresponde
  let nextFollowUpAt: Date | null = null
  let nextStatus: 'pending' | 'sent' = 'sent'
  if (hasMore) {
    const nextDelayHours = retryHours[Math.min(newCount, retryHours.length - 1)] ?? 72
    nextFollowUpAt = new Date(Date.now() + nextDelayHours * 60 * 60 * 1000)
    nextStatus = 'pending'
  }

  await db.update(leads)
    .set({
      followUpCount: newCount,
      followUpStatus: nextStatus,
      nextFollowUpAt,
      lastContactedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(leads.id, lead.id))

  await db.insert(activityLog).values({
    leadId: lead.id,
    action: 'follow_up_sent',
    metadata: {
      attempt: newCount,
      usedTemplate: hoursSinceLast >= 24,
      hasMore,
      nextFollowUpAt: nextFollowUpAt?.toISOString() ?? null,
    },
  })
}

async function generateFollowUpMessage(
  lead: typeof leads.$inferSelect,
  contact: typeof contacts.$inferSelect,
  history: Array<typeof messages.$inferSelect>,
  scenario: string,
): Promise<string> {
  const recent = history
    .filter((m) => m.senderType !== 'system' && m.contentType !== 'internal_note')
    .slice(-8)
    .map((m) => `${m.senderType === 'contact' ? 'Cliente' : 'Nosotros'}: ${m.body ?? ''}`)
    .join('\n')

  const scenarioHint =
    scenario === 'stalling'
      ? 'El cliente dijo que lo iba a pensar o que avisaría después.'
      : 'El cliente no respondió desde hace tiempo.'

  const prompt = `Sos un vendedor amigable. ${scenarioHint}

Historial reciente:
${recent}

Escribí UN mensaje corto (máximo 2 oraciones) para retomar la conversación de forma natural y devolver el interés. No uses saludos formales, no uses markdown, no menciones que es un seguimiento automático. Respondé solo con el mensaje.`

  const response = await withRetry(
    () =>
      anthropic.messages.create({
        model: BOT_MODEL,
        thinking: BOT_THINKING,
        max_tokens: 200,
        messages: [{ role: 'user', content: prompt }],
      }),
    2,
    800,
  )

  return response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim()
}

function resolveParam(
  param: TemplateParameter,
  lead: typeof leads.$inferSelect,
  contact: typeof contacts.$inferSelect,
): string {
  switch (param.source) {
    case 'contact.name': return contact.name
    case 'contact.firstName': return primerNombre(contact.name)
    case 'lead.productInterest': return lead.productInterest ?? ''
    case 'lead.notes': return lead.notes ?? ''
    case 'custom': return param.value ?? ''
    default: return ''
  }
}

// ─── Seguimiento después de enviar una propuesta ─────────────────────────────

/**
 * Programa el seguimiento de una propuesta recién enviada: a N horas del
 * último mensaje del cliente (dentro de la ventana de 24 hs → texto libre) o,
 * si eso ya no es posible, 22 hs después de la propuesta (va por plantilla).
 * Ocupa el único slot de seguimiento del lead (pisa uno pendiente de otro tipo).
 */
export async function programarSeguimientoPropuesta(leadId: string): Promise<void> {
  const config = await db.query.followUpConfig.findFirst()
  if (config && (!config.isEnabled || !config.propuestaEnabled)) return

  const lead = await db.query.leads.findFirst({
    where: eq(leads.id, leadId),
    columns: { id: true, isOpen: true, botEnabled: true, botQualified: true },
  })
  if (!lead || !lead.isOpen) return
  if (botApagadoAMano(lead) || await botApagadoPorVendedor(lead.id)) {
    await db.insert(activityLog).values({
      leadId,
      action: 'follow_up_cancelled',
      metadata: { reason: 'propuesta', motivo: MOTIVO_BOT_APAGADO_A_MANO, momento: 'al programar' },
    })
    return
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, leadId),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) return

  const ultimo = await db.query.messages.findFirst({
    where: and(eq(messages.conversationId, conversation.id), eq(messages.direction, 'inbound')),
    orderBy: [desc(messages.sentAt)],
    columns: { sentAt: true },
  })

  const plan = calcularEnvioSeguimientoPropuesta({
    ahora: new Date(),
    ultimoMensajeClienteAt: ultimo?.sentAt ?? null,
    horasDesdeUltimoMensaje: config?.propuestaHoras ?? 23,
  })

  await db.update(leads)
    .set({ nextFollowUpAt: plan.enviarAt, followUpStatus: 'pending', followUpReason: 'propuesta', updatedAt: new Date() })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_scheduled',
    metadata: { reason: 'propuesta', nextFollowUpAt: plan.enviarAt.toISOString(), dentroVentana: plan.dentroVentana },
  })
}

/** El cliente escribió: el seguimiento de la propuesta ya no hace falta. */
export async function cancelarSeguimientoPropuestaPorRespuesta(leadId: string): Promise<boolean> {
  const rows = await db.update(leads)
    .set({ nextFollowUpAt: null, followUpStatus: 'cancelled', updatedAt: new Date() })
    .where(and(eq(leads.id, leadId), eq(leads.followUpStatus, 'pending'), eq(leads.followUpReason, 'propuesta')))
    .returning({ id: leads.id })
  if (rows.length === 0) return false

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_cancelled',
    metadata: { reason: 'propuesta', motivo: 'el cliente respondió' },
  })
  // Que haya contestado no corta la cadencia: queda el recordatorio del día 3
  await seguirCadenciaPropuesta(leadId)
  return true
}

/**
 * Llegó un mensaje de la persona, venga por la rama de lead o por la de
 * cliente del webhook: los seguimientos que esperaban respuesta se resuelven.
 * Propuesta → se cancela. Indagación → se cancela, salvo un "más adelante" al
 * mensaje final, que cierra el lead como perdido. Último seguimiento → se
 * cancela el cierre, salvo respuestas automáticas de negocios.
 */
export async function manejarRespuestaDelContacto(
  leadId: string,
  msg: { tipo: string; texto: string | null },
): Promise<void> {
  await cancelarSeguimientoPropuestaPorRespuesta(leadId)
  await cancelarPreguntaPropuestaVistaPorRespuesta(leadId)
  await manejarRespuestaClienteIndagacion(leadId, msg.texto ?? '')
  await manejarRespuestaUltimoSeguimiento(leadId, msg)
}

// ─── Pregunta "¿pudiste ver la propuesta?" (espera mínima de una hora) ───────

/**
 * La persona acusó recibo de la propuesta enseguida ("gracias", "ok"): el bot
 * no le pregunta al toque qué le parecieron los números. Se programa la
 * pregunta para una hora después de la propuesta, en horario permitido.
 */
export async function programarPreguntaPropuestaVista(leadId: string, propuestaEnviadaAt: Date): Promise<void> {
  const config = await db.query.followUpConfig.findFirst()
  if (config && !config.isEnabled) return

  const lead = await db.query.leads.findFirst({
    where: eq(leads.id, leadId),
    columns: { id: true, isOpen: true, botEnabled: true },
  })
  if (!lead || !lead.isOpen || !lead.botEnabled) return

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, leadId),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) return

  const enviarAt = calcularPreguntaPropuestaVista(propuestaEnviadaAt, new Date(), horarioDe(config))

  await db.update(leads)
    .set({ nextFollowUpAt: enviarAt, followUpStatus: 'pending', followUpReason: REASON_PROPUESTA_VISTA, updatedAt: new Date() })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_scheduled',
    metadata: { reason: REASON_PROPUESTA_VISTA, nextFollowUpAt: enviarAt.toISOString() },
  })
}

/** La persona volvió a escribir antes de la hora: el bot ya le contesta, la pregunta sobra. */
export async function cancelarPreguntaPropuestaVistaPorRespuesta(leadId: string): Promise<boolean> {
  const rows = await db.update(leads)
    .set({ nextFollowUpAt: null, followUpStatus: 'cancelled', updatedAt: new Date() })
    .where(and(eq(leads.id, leadId), eq(leads.followUpStatus, 'pending'), eq(leads.followUpReason, REASON_PROPUESTA_VISTA)))
    .returning({ id: leads.id })
  if (rows.length === 0) return false

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_cancelled',
    metadata: { reason: REASON_PROPUESTA_VISTA, motivo: 'el cliente volvió a escribir' },
  })
  await seguirCadenciaPropuesta(leadId)
  return true
}

/**
 * Manda la pregunta a nombre del bot (texto libre: estamos dentro de la
 * ventana de 24 hs porque la persona escribió hace menos de un día). Después
 * vuelve a dejar programado el seguimiento normal de propuesta por si no
 * contesta.
 */
async function procesarPreguntaPropuestaVista(lead: typeof leads.$inferSelect): Promise<void> {
  const marcar = async (status: 'sent' | 'failed' | 'cancelled', metadata: Record<string, unknown>) => {
    await db.update(leads)
      .set({ followUpStatus: status, nextFollowUpAt: null, lastContactedAt: status === 'sent' ? new Date() : undefined, updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({
      leadId: lead.id,
      action: status === 'sent' ? 'follow_up_sent' : 'follow_up_cancelled',
      metadata: { reason: REASON_PROPUESTA_VISTA, ...metadata },
    })
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, lead.id),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) {
    await marcar('failed', { motivo: 'sin_conversacion' })
    return
  }

  const [programado] = await db
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(and(
      eq(activityLog.leadId, lead.id),
      eq(activityLog.action, 'follow_up_scheduled'),
      sql`${activityLog.metadata}->>'reason' = ${REASON_PROPUESTA_VISTA}`,
    ))
    .orderBy(desc(activityLog.createdAt))
    .limit(1)
  let mensajesDelClienteDesdeProgramado = 0
  if (programado) {
    const [fila] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(eq(messages.conversationId, conversation.id), eq(messages.direction, 'inbound'), gt(messages.sentAt, programado.createdAt)))
    mensajesDelClienteDesdeProgramado = fila?.total ?? 0
  }
  const etapaPropuesta = await db.query.pipelineStages.findFirst({
    where: eq(pipelineStages.slug, SLUG_ETAPA_PROPUESTA_ENVIADA),
    columns: { id: true },
  })
  const omitir = motivoParaOmitirPreguntaPropuestaVista({
    mensajesDelClienteDesdeProgramado,
    botEnabled: lead.botEnabled,
    enEtapaPropuesta: etapaPropuesta ? lead.stageId === etapaPropuesta.id : null,
  })
  if (omitir) {
    await marcar('cancelled', { motivo: omitir })
    return
  }

  if (!(await estaDentroDe24h(conversation.id))) {
    // Raro (la persona escribió hace menos de un día): queda para el seguimiento por plantilla
    await marcar('cancelled', { motivo: 'ventana de 24 hs cerrada' })
    await programarSeguimientoPropuesta(lead.id)
    return
  }

  const waMessageId = await sendTextMessage(conversation.waContactPhone, PREGUNTA_PROPUESTA_VISTA)
  await db.insert(messages).values({
    conversationId: conversation.id,
    waMessageId,
    direction: 'outbound',
    senderType: 'bot',
    contentType: 'text',
    body: PREGUNTA_PROPUESTA_VISTA,
    isRead: true,
    sentAt: new Date(),
  })
  await db.execute(sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversation.id}`)
  await marcar('sent', {})
  await publishCrmEvent({ type: 'new_message', conversationId: conversation.id, leadId: lead.id, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })

  // Si tampoco contesta a esto, sigue el seguimiento normal de propuesta
  await programarSeguimientoPropuesta(lead.id)
}

// ─── Seguimiento después de la muestra ───────────────────────────────────────

/**
 * Programa el seguimiento de la muestra: N días (5) después de entregada,
 * dentro del horario permitido. Pisa cualquier otro seguimiento pendiente del
 * lead (el de propuesta ya no aplica: la muestra es un paso posterior).
 */
export async function programarSeguimientoMuestra(leadId: string, entregadaAt: Date): Promise<void> {
  const config = await db.query.followUpConfig.findFirst()
  if (config && (!config.isEnabled || !config.muestraSeguimientoEnabled)) return

  const lead = await db.query.leads.findFirst({
    where: eq(leads.id, leadId),
    columns: { id: true, isOpen: true, botEnabled: true, botQualified: true },
  })
  if (!lead || !lead.isOpen) return
  if (botApagadoAMano(lead) || await botApagadoPorVendedor(lead.id)) {
    await db.insert(activityLog).values({
      leadId,
      action: 'follow_up_cancelled',
      metadata: { reason: REASON_MUESTRA, motivo: MOTIVO_BOT_APAGADO_A_MANO, momento: 'al programar' },
    })
    return
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, leadId),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) return

  const enviarAt = calcularSeguimientoMuestra(entregadaAt, config?.muestraSeguimientoDias ?? MUESTRA_SEGUIMIENTO_DIAS_DEFAULT, horarioDe(config))

  await db.update(leads)
    .set({ nextFollowUpAt: enviarAt, followUpStatus: 'pending', followUpReason: REASON_MUESTRA, updatedAt: new Date() })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_scheduled',
    metadata: { reason: REASON_MUESTRA, nextFollowUpAt: enviarAt.toISOString() },
  })
}

/**
 * Manda la plantilla "¿qué te pareció la muestra?" (configurada en Ajustes →
 * Seguimiento). Sale a nombre del bot: si la persona contesta, el bot en modo
 * post-propuesta sigue la charla hacia el primer pedido. Solo sale tras 48 hs
 * sin charla, con la ventana de 24 hs cerrada: siempre va por plantilla.
 */
async function procesarSeguimientoMuestra(
  lead: typeof leads.$inferSelect,
  config: typeof followUpConfig.$inferSelect | null,
): Promise<void> {
  const marcar = async (status: 'sent' | 'failed' | 'cancelled', metadata: Record<string, unknown>) => {
    await db.update(leads)
      .set({ followUpStatus: status, nextFollowUpAt: null, lastContactedAt: status === 'sent' ? new Date() : undefined, updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({
      leadId: lead.id,
      action: status === 'sent' ? 'follow_up_sent' : 'follow_up_cancelled',
      metadata: { reason: REASON_MUESTRA, ...metadata },
    })
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, lead.id),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) {
    await marcar('failed', { motivo: 'sin_conversacion' })
    return
  }

  // Que haya contestado la guía no cancela: solo se mira si la charla está
  // viva ahora (cliente o vendedor escribieron hace < 48 hs) o si el lead
  // ya avanzó de etapa. Plantillas y notas internas no cuentan.
  const [ultimo] = await db
    .select({ at: sql<Date | null>`max(${messages.sentAt})` })
    .from(messages)
    .where(and(
      eq(messages.conversationId, conversation.id),
      sql`(${messages.direction} = 'inbound' OR (${messages.senderType} = 'agent' AND ${messages.contentType} NOT IN ('template', 'internal_note')))`,
    ))
  const ultimoMensajeHumanoAt = ultimo?.at ? new Date(ultimo.at) : null
  const etapaMuestra = await db.query.pipelineStages.findFirst({
    where: eq(pipelineStages.slug, SLUG_ETAPA_MUESTRA_ENVIADA),
    columns: { id: true },
  })
  const horario = horarioDe(config)
  const seguimientoOriginal = calcularSeguimientoMuestra(
    lead.muestraEntregadaAt ?? new Date(),
    config?.muestraSeguimientoDias ?? MUESTRA_SEGUIMIENTO_DIAS_DEFAULT,
    horario,
  )
  // Lo que escribió el cliente desde la entrega: si ya contó que la recibió,
  // "¿te llegó bien?" queda mal.
  const entregadaAt = lead.muestraEntregadaAt
  const mensajesClienteTrasEntrega = entregadaAt
    ? (await db
        .select({ body: messages.body })
        .from(messages)
        .where(and(
          eq(messages.conversationId, conversation.id),
          eq(messages.direction, 'inbound'),
          gt(messages.sentAt, entregadaAt),
        ))).map((m) => m.body ?? '')
    : []
  // Retiro en fábrica: registrarMuestraEntregada marca el aviso en el mismo instante de la entrega
  const muestraEnMano = !!entregadaAt && !!lead.muestraAvisadaAt
    && lead.muestraAvisadaAt.getTime() === entregadaAt.getTime()

  const accion = decidirSeguimientoMuestra({
    ahora: new Date(),
    ultimoMensajeHumanoAt,
    limite: limitePosponerMuestra(seguimientoOriginal),
    enEtapaMuestra: etapaMuestra ? lead.stageId === etapaMuestra.id : null,
    botApagadoAMano: botApagadoAMano(lead) || await botApagadoPorVendedor(lead.id),
    muestraEnMano,
    mensajesClienteTrasEntrega,
    horario,
  })
  if (accion.tipo === 'omitir') {
    await marcar('cancelled', { motivo: accion.motivo })
    return
  }
  if (accion.tipo === 'posponer') {
    await db.update(leads)
      .set({ nextFollowUpAt: accion.hasta, followUpStatus: 'pending', updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({
      leadId: lead.id,
      action: 'follow_up_scheduled',
      metadata: { reason: REASON_MUESTRA, nextFollowUpAt: accion.hasta.toISOString(), motivo: 'charla activa: se pospone' },
    })
    return
  }

  const templateLang = config?.muestraSeguimientoTemplateLang?.trim() || 'es'
  const templateName = await plantillaVigente(
    config?.muestraSeguimientoTemplateName?.trim() || MUESTRA_SEGUIMIENTO_TEMPLATE_DEFAULT,
    templateLang,
  )
  const tmpl = templateName
    ? await db.query.whatsappTemplates.findFirst({
        where: and(
          eq(whatsappTemplates.name, templateName),
          eq(whatsappTemplates.language, templateLang),
          eq(whatsappTemplates.status, 'APPROVED'),
        ),
        columns: { bodyText: true, variables: true },
      })
    : null
  if (!tmpl || !templateName) {
    await db.insert(messages).values({
      conversationId: conversation.id,
      direction: 'outbound',
      senderType: 'system',
      contentType: 'internal_note',
      body: 'Seguimiento de la muestra pendiente: no hay plantilla aprobada configurada en Ajustes → Seguimiento → Después de la muestra. Preguntale a mano qué le pareció.',
      isRead: true,
      sentAt: new Date(),
    })
    await marcar('failed', { motivo: MOTIVO_SIN_PLANTILLA_MUESTRA })
    await publishCrmEvent({ type: 'new_message', conversationId: conversation.id, leadId: lead.id, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })
    return
  }

  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, lead.contactId), columns: { name: true } })
  const vendedorNombre = await nombreVendedorParaSeguimiento(lead)
  const vars = variablesParaChat(tmpl.bodyText, tmpl.variables)
  const valores = resolveTemplateVariables(vars, {
    clienteNombre: contact?.name ?? undefined,
    vendedorNombre: vendedorNombre ?? undefined,
    productoInteres: lead.productInterest ?? undefined,
  })
  const body = applyTemplateValues(tmpl.bodyText, valores).trim()
  const waMessageId = await sendTemplateMessage(conversation.waContactPhone, templateName, templateLang, buildBodyComponents(valores))

  // A nombre del bot: la respuesta de la persona la sigue el bot post-propuesta
  await db.insert(messages).values({
    conversationId: conversation.id,
    waMessageId,
    direction: 'outbound',
    senderType: 'bot',
    contentType: 'template',
    body,
    isRead: true,
    sentAt: new Date(),
  })
  await db.execute(sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversation.id}`)
  await marcar('sent', { template: templateName })
  await publishCrmEvent({ type: 'new_message', conversationId: conversation.id, leadId: lead.id, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })
}

/** Motivo para no mandar el seguimiento de propuesta al momento de procesarlo, o null. */
async function motivoParaOmitirEnvioPropuesta(
  lead: typeof leads.$inferSelect,
  conversationId: string,
): Promise<string | null> {
  // Cuándo se programó: la última actividad follow_up_scheduled de propuesta
  const [programado] = await db
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(and(
      eq(activityLog.leadId, lead.id),
      eq(activityLog.action, 'follow_up_scheduled'),
      sql`${activityLog.metadata}->>'reason' = 'propuesta'`,
    ))
    .orderBy(desc(activityLog.createdAt))
    .limit(1)

  let mensajesDelClienteDesdeProgramado = 0
  if (programado) {
    const [fila] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(
        eq(messages.conversationId, conversationId),
        eq(messages.direction, 'inbound'),
        gt(messages.sentAt, programado.createdAt),
      ))
    mensajesDelClienteDesdeProgramado = fila?.total ?? 0
  }

  const etapaPropuesta = await db.query.pipelineStages.findFirst({
    where: eq(pipelineStages.slug, SLUG_ETAPA_PROPUESTA_ENVIADA),
    columns: { id: true },
  })
  const enEtapaPropuesta = etapaPropuesta ? lead.stageId === etapaPropuesta.id : null

  return motivoParaOmitirSeguimientoPropuesta({
    mensajesDelClienteDesdeProgramado,
    enEtapaPropuesta,
    botApagadoAMano: botApagadoAMano(lead) || await botApagadoPorVendedor(lead.id),
  })
}

/** Cuándo salió la última propuesta (registro propuesta_enviada). */
async function envioPropuestaAt(leadId: string): Promise<Date | null> {
  const row = await db.query.activityLog.findFirst({
    where: and(eq(activityLog.leadId, leadId), eq(activityLog.action, 'propuesta_enviada')),
    orderBy: [desc(activityLog.createdAt)],
    columns: { createdAt: true },
  })
  return row?.createdAt ?? null
}

async function nombreVendedorParaSeguimiento(lead: typeof leads.$inferSelect): Promise<string | null> {
  const propuesta = await db.query.propuestas.findFirst({
    where: and(eq(propuestas.leadId, lead.id), isNull(propuestas.deletedAt)),
    orderBy: [desc(propuestas.updatedAt)],
    columns: { creadoPor: true },
  })
  const userId = propuesta?.creadoPor ?? lead.assignedTo
  if (!userId) return null
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { name: true } })
  return user?.name ?? null
}

async function procesarSeguimientoPropuesta(
  lead: typeof leads.$inferSelect,
  config: typeof followUpConfig.$inferSelect | null,
): Promise<void> {
  const marcar = async (status: 'sent' | 'failed' | 'cancelled', metadata: Record<string, unknown>) => {
    await db.update(leads)
      .set({ followUpStatus: status, nextFollowUpAt: null, lastContactedAt: status === 'sent' ? new Date() : undefined, updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({
      leadId: lead.id,
      // No hay valor 'failed' en el enum de actividad: se registra como cancelado con el motivo
      action: status === 'sent' ? 'follow_up_sent' : 'follow_up_cancelled',
      metadata: { reason: 'propuesta', ...metadata },
    })
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, lead.id),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) {
    await marcar('failed', { motivo: 'sin_conversacion' })
    return
  }

  // Red de seguridad por si el webhook no llegó a cancelar (p. ej. la persona
  // ya figura como cliente y sus mensajes entran por otra rama): si escribió
  // después de programarse el seguimiento, o el lead ya avanzó de etapa, no
  // se manda.
  const omitir = await motivoParaOmitirEnvioPropuesta(lead, conversation.id)
  if (omitir) {
    await marcar('cancelled', { motivo: omitir })
    await seguirCadenciaPropuesta(lead.id)
    return
  }
  // El PDF no le llegó: no se le pregunta si lo vio (el vendedor ya tiene el aviso para reenviarlo)
  if (await ultimaPropuestaNoLlego(conversation.id)) {
    await marcar('cancelled', { motivo: 'la propuesta no le llegó al cliente (WhatsApp la rechazó)' })
    return
  }
  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, lead.contactId), columns: { name: true } })
  const vendedorNombre = await nombreVendedorParaSeguimiento(lead)
  const clienteNombre = contact?.name ?? null

  const dentroVentana = await estaDentroDe24h(conversation.id)
  let body: string
  let contentType: 'text' | 'template'
  let waMessageId: string | null = null

  if (dentroVentana) {
    body = renderMensajeSeguimientoPropuesta(config?.propuestaMensaje, { clienteNombre, vendedorNombre })
    contentType = 'text'
    waMessageId = await sendTextMessage(conversation.waContactPhone, body)
  } else {
    const templateLang = config?.propuestaTemplateLang ?? 'es'
    const buscarPlantilla = (name: string) =>
      db.query.whatsappTemplates.findFirst({
        where: and(
          eq(whatsappTemplates.name, name),
          eq(whatsappTemplates.language, templateLang),
          eq(whatsappTemplates.status, 'APPROVED'),
        ),
        columns: { bodyText: true, variables: true },
      })
    let templateName = await plantillaVigente(config?.propuestaTemplateName?.trim() || PROPUESTA_TEMPLATE_DEFAULT, templateLang)
    let tmpl = templateName ? await buscarPlantilla(templateName) : null

    // La plantilla aprobada dice "la cotización que te mandé ayer": solo se usa
    // si la propuesta salió el día anterior. Si no (se pospuso, salió hoy o
    // hace días), va la versión sin "ayer"; si esa todavía no está aprobada en
    // Meta, se saltea y sigue la cadencia (recordatorio del día 3).
    const enviadaAt = await envioPropuestaAt(lead.id)
    if (tmpl && plantillaDiceAyer(tmpl.bodyText) && enviadaAt && diasCalendarioAR(enviadaAt, new Date()) !== 1) {
      const sinAyer = await buscarPlantilla(PROPUESTA_TEMPLATE_SIN_AYER)
      if (!sinAyer || plantillaDiceAyer(sinAyer.bodyText)) {
        await marcar('cancelled', { motivo: `la plantilla dice "ayer", la propuesta no salió ayer y "${PROPUESTA_TEMPLATE_SIN_AYER}" no está aprobada` })
        await seguirCadenciaPropuesta(lead.id)
        return
      }
      templateName = PROPUESTA_TEMPLATE_SIN_AYER
      tmpl = sinAyer
    }

    if (!tmpl || !templateName) {
      // Sin plantilla de respaldo: nota interna para que el vendedor lo mande a mano
      await db.insert(messages).values({
        conversationId: conversation.id,
        direction: 'outbound',
        senderType: 'system',
        contentType: 'internal_note',
        body: 'Seguimiento de propuesta pendiente: la ventana de 24 hs está cerrada y no hay plantilla de respaldo configurada (Ajustes → Seguimiento). Mandalo a mano desde el panel de plantillas del chat.',
        isRead: true,
        sentAt: new Date(),
      })
      await marcar('failed', { motivo: 'ventana_cerrada_sin_plantilla' })
      await publishCrmEvent({ type: 'new_message', conversationId: conversation.id, leadId: lead.id, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })
      await seguirCadenciaPropuesta(lead.id)
      return
    }

    const vars = variablesParaChat(tmpl.bodyText, tmpl.variables)
    const valores = resolveTemplateVariables(vars, {
      clienteNombre: clienteNombre ?? undefined,
      vendedorNombre: vendedorNombre ?? undefined,
      productoInteres: lead.productInterest ?? undefined,
    })
    body = applyTemplateValues(tmpl.bodyText, valores).trim()
    contentType = 'template'
    waMessageId = await sendTemplateMessage(conversation.waContactPhone, templateName, templateLang, buildBodyComponents(valores))
  }

  await db.insert(messages).values({
    conversationId: conversation.id,
    waMessageId,
    direction: 'outbound',
    senderType: 'system',
    contentType,
    body,
    isRead: true,
    sentAt: new Date(),
  })
  await db.execute(
    sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversation.id}`,
  )
  await marcar('sent', { usedTemplate: !dentroVentana })
  await publishCrmEvent({ type: 'new_message', conversationId: conversation.id, leadId: lead.id, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })
  await seguirCadenciaPropuesta(lead.id)
}

// ─── Seguimiento de indagación (leads en Nuevo que dejan de responder al bot) ─

type FollowUpCfg = typeof followUpConfig.$inferSelect | null | undefined

function horarioDe(config: FollowUpCfg): HorarioPermitido {
  return { desde: config?.horarioDesde ?? 8, hasta: config?.horarioHasta ?? 22, offsetHoras: OFFSET_ARGENTINA_HORAS }
}

/** ¿El lead sigue en indagación: abierto, en Nuevo y con el bot calificando? */
async function leadEnIndagacion(leadId: string): Promise<(typeof leads.$inferSelect) | null> {
  const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId) })
  if (!lead || !lead.isOpen || !lead.botEnabled || lead.botQualified) return null
  const stage = await db.query.pipelineStages.findFirst({ where: eq(pipelineStages.id, lead.stageId), columns: { slug: true } })
  if (stage?.slug !== 'nuevo') return null
  return lead
}

/**
 * El bot acaba de escribir: programar el primer seguimiento a N horas si la
 * persona no responde. Cada mensaje del bot reinicia el reloj.
 */
export async function programarSeguimientoIndagacion(leadId: string): Promise<void> {
  const config = await db.query.followUpConfig.findFirst()
  if (config && (!config.isEnabled || !config.indagacionEnabled)) return
  const lead = await leadEnIndagacion(leadId)
  if (!lead) return

  const at = calcularPrimerSeguimiento(new Date(), config?.indagacionHoras ?? 2, horarioDe(config))
  await db.update(leads)
    .set({ nextFollowUpAt: at, followUpStatus: 'pending', followUpReason: 'indagacion', updatedAt: new Date() })
    .where(eq(leads.id, leadId))
  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_scheduled',
    metadata: { reason: 'indagacion', nextFollowUpAt: at.toISOString() },
  })
}

/**
 * Llegó un mensaje de la persona. Si estaba esperando respuesta al mensaje
 * final y la respuesta es "más adelante / lo pienso", pasa a Perdido. En
 * cualquier otro caso, cancela el seguimiento pendiente y la charla sigue.
 * Devuelve true si el lead se cerró como perdido.
 */
export async function manejarRespuestaClienteIndagacion(leadId: string, texto: string): Promise<boolean> {
  const lead = await db.query.leads.findFirst({
    where: eq(leads.id, leadId),
    columns: { id: true, followUpStatus: true, followUpReason: true, isOpen: true },
  })
  if (!lead || !lead.isOpen) return false
  const reason = lead.followUpReason
  if (reason !== 'indagacion' && reason !== 'indagacion_final' && reason !== 'indagacion_cierre') return false

  const esperandoRespuestaAlFinal =
    (reason === 'indagacion_final' && lead.followUpStatus === 'sent') || reason === 'indagacion_cierre'
  if (esperandoRespuestaAlFinal && texto.trim()) {
    const config = await db.query.followUpConfig.findFirst()
    if (detectStalling(texto, config?.stallingPhrases ?? [])) {
      await marcarLeadPerdido(leadId, 'Respondió al mensaje final que lo deja para más adelante', MOTIVO_AUTO_DESISTIO)
      return true
    }
  }

  if (lead.followUpStatus === 'pending') {
    await db.update(leads)
      .set({ nextFollowUpAt: null, followUpStatus: 'cancelled', updatedAt: new Date() })
      .where(eq(leads.id, leadId))
    await db.insert(activityLog).values({
      leadId,
      action: 'follow_up_cancelled',
      metadata: { reason, motivo: 'la persona respondió' },
    })
  }
  return false
}

/** Cierra el lead en "Cerrado Perdido" con nota y actividad. */
export async function marcarLeadPerdido(leadId: string, motivo: string, codigo: MotivoPerdida = MOTIVO_AUTO_SIN_RESPUESTA): Promise<void> {
  const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId), columns: { id: true, stageId: true, assignedTo: true } })
  if (!lead) return
  const perdido = await db.query.pipelineStages.findFirst({ where: eq(pipelineStages.slug, 'cerrado-lost'), columns: { id: true } })
    ?? await db.query.pipelineStages.findFirst({ where: and(eq(pipelineStages.isTerminal, true), eq(pipelineStages.isWon, false)), columns: { id: true } })

  await db.update(leads)
    .set({
      ...(perdido ? { stageId: perdido.id } : {}),
      isOpen: false,
      botEnabled: false,
      nextFollowUpAt: null,
      followUpStatus: 'sent',
      perdidoAt: new Date(),
      motivoPerdida: codigo,
      motivoPerdidaDetalle: motivo,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'stage_changed',
    metadata: { fromStageId: lead.stageId, toStageId: perdido?.id ?? null, auto: true, motivoPerdida: codigo, detalle: motivo },
  })

  const conversation = await db.query.conversations.findFirst({ where: eq(conversations.leadId, leadId), columns: { id: true } })
  if (conversation) {
    await db.insert(messages).values({
      conversationId: conversation.id,
      direction: 'outbound',
      senderType: 'system',
      contentType: 'internal_note',
      body: `Lead cerrado como perdido automáticamente: ${motivo}. Si vuelve a escribir, se crea un lead nuevo con esta misma conversación.`,
      isRead: true,
      sentAt: new Date(),
    })
  }

  await publishCrmEvent({
    type: 'lead_updated',
    leadId,
    assignedTo: lead.assignedTo ?? null,
    oldAssigned: lead.assignedTo ?? null,
    stageId: perdido?.id ?? '',
    oldStageId: lead.stageId,
  })
}

async function procesarSeguimientoIndagacion(
  lead: typeof leads.$inferSelect,
  config: FollowUpCfg,
): Promise<void> {
  const reason = lead.followUpReason as 'indagacion' | 'indagacion_final' | 'indagacion_cierre'

  // Cierre: pasó el plazo del mensaje final sin respuesta
  if (reason === 'indagacion_cierre') {
    await marcarLeadPerdido(lead.id, 'Sin respuesta al mensaje final de seguimiento', MOTIVO_AUTO_SIN_RESPUESTA)
    return
  }

  const cancelar = async (motivo: string) => {
    await db.update(leads)
      .set({ nextFollowUpAt: null, followUpStatus: 'cancelled', updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({ leadId: lead.id, action: 'follow_up_cancelled', metadata: { reason, motivo } })
  }

  // Si ya no está en indagación (lo tomó un humano, cambió de etapa, se cerró), no molestar
  const vigente = await leadEnIndagacion(lead.id)
  if (!vigente) {
    await cancelar('el lead ya no está en indagación')
    return
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, lead.id),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) {
    await cancelar('sin conversación de WhatsApp')
    return
  }

  const ultimoInbound = await db.query.messages.findFirst({
    where: and(eq(messages.conversationId, conversation.id), eq(messages.direction, 'inbound')),
    orderBy: [desc(messages.sentAt)],
    columns: { sentAt: true },
  })
  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, lead.contactId), columns: { name: true } })
  const datos = { clienteNombre: contact?.name ?? null, productoInteres: lead.productInterest }

  if (!(await estaDentroDe24h(conversation.id))) {
    // Sin ventana no se puede mandar texto libre. Se deja nota y se sigue el flujo.
    await db.insert(messages).values({
      conversationId: conversation.id,
      direction: 'outbound',
      senderType: 'system',
      contentType: 'internal_note',
      body: `Seguimiento de indagación (${reason === 'indagacion' ? 'retomar' : 'mensaje final'}) no enviado: la ventana de 24 hs está cerrada. Podés mandarle una plantilla desde el chat.`,
      isRead: true,
      sentAt: new Date(),
    })
    if (reason === 'indagacion_final') {
      await programarCierre(lead.id, config)
    } else {
      await cancelar('ventana de 24 hs cerrada')
    }
    return
  }

  let body: string
  if (reason === 'indagacion') {
    body = (await generarMensajeRetomar(lead.id, conversation.id))
      ?? renderMensajeIndagacion(config?.indagacionMensajeRetomar, datos, MENSAJE_RETOMAR_FALLBACK)
  } else {
    body = renderMensajeIndagacion(config?.indagacionMensajeFinal, datos, MENSAJE_FINAL_DEFAULT)
  }

  const waMessageId = await sendTextMessage(conversation.waContactPhone, body)
  await db.insert(messages).values({
    conversationId: conversation.id,
    waMessageId,
    direction: 'outbound',
    senderType: 'bot',
    contentType: 'text',
    body,
    isRead: true,
    sentAt: new Date(),
  })
  await db.execute(
    sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversation.id}`,
  )
  await publishCrmEvent({ type: 'new_message', conversationId: conversation.id, leadId: lead.id, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })

  if (reason === 'indagacion') {
    // Programar el mensaje final dentro de la ventana de 24 hs
    const ahora = new Date()
    const at = calcularSeguimientoFinal({
      ultimoMensajeClienteAt: ultimoInbound?.sentAt ?? ahora,
      horas: config?.indagacionFinalHoras ?? 23,
      ahora,
      noAntesDe: new Date(ahora.getTime() + 60 * 60 * 1000),
      horario: horarioDe(config),
    })
    await db.update(leads)
      .set({ nextFollowUpAt: at, followUpStatus: 'pending', followUpReason: 'indagacion_final', lastContactedAt: ahora, updatedAt: ahora })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({
      leadId: lead.id,
      action: 'follow_up_sent',
      metadata: { reason: 'indagacion', next: 'indagacion_final', nextFollowUpAt: at.toISOString() },
    })
  } else {
    await db.update(leads)
      .set({ followUpStatus: 'sent', lastContactedAt: new Date(), updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await db.insert(activityLog).values({ leadId: lead.id, action: 'follow_up_sent', metadata: { reason: 'indagacion_final' } })
    await programarCierre(lead.id, config)
  }
}

/** Después del mensaje final: si no responde en K horas, pasa a Perdido. */
async function programarCierre(leadId: string, config: FollowUpCfg): Promise<void> {
  const at = new Date(Date.now() + (config?.indagacionCierreHoras ?? 24) * 60 * 60 * 1000)
  await db.update(leads)
    .set({ nextFollowUpAt: at, followUpStatus: 'pending', followUpReason: 'indagacion_cierre', updatedAt: new Date() })
    .where(eq(leads.id, leadId))
  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_scheduled',
    metadata: { reason: 'indagacion_cierre', nextFollowUpAt: at.toISOString() },
  })
}

// ─── Último seguimiento (botón del panel del lead) ────────────────────────────
// El vendedor manda la plantilla aprobada configurada y arranca el plazo: si
// nadie contesta en N horas del horario permitido, el lead pasa a Perdido con
// "Dejó de responder". Reglas puras en ./ultimo-seguimiento.ts.

export type PreparacionUltimoSeguimiento =
  | {
      ok: true
      lead: typeof leads.$inferSelect
      conversationId: string
      waContactPhone: string
      templateName: string
      templateLang: string
      valores: string[]
      body: string
      cierraEl: Date
      /** Se puede mandar, pero conviene que el vendedor lo lea antes */
      aviso: string | null
    }
  | { ok: false; motivo: string; templateName: string; cierraEl: Date }

/** Plantilla configurada, o su reemplazo de utilidad si Meta ya lo aprobó (lib/whatsapp/reemplazos.ts). */
async function plantillaUltimoSeguimiento(config: FollowUpCfg): Promise<{ templateName: string; templateLang: string }> {
  const templateLang = config?.ultimoSeguimientoTemplateLang?.trim() || 'es'
  return {
    templateName: await plantillaVigente(config?.ultimoSeguimientoTemplateName?.trim() || ULTIMO_SEGUIMIENTO_TEMPLATE_DEFAULT, templateLang),
    templateLang,
  }
}

/**
 * ¿Esta plantilla es la de último seguimiento (Ajustes → Seguimiento)? Lo usa
 * el envío de plantillas del chat: si el vendedor la elige desde el selector,
 * tiene que pasar lo mismo que con el botón (plazo de cierre + nota), y no
 * quedar el lead colgado sin cierre.
 */
export async function esPlantillaUltimoSeguimiento(templateName: string, templateLang: string): Promise<boolean> {
  const config = await db.query.followUpConfig.findFirst()
  const ult = await plantillaUltimoSeguimiento(config)
  // También la original de marketing, por si queda algún envío masivo armado con ella
  const original = config?.ultimoSeguimientoTemplateName?.trim() || ULTIMO_SEGUIMIENTO_TEMPLATE_DEFAULT
  return (templateName === ult.templateName || templateName === original) && templateLang === ult.templateLang
}

/**
 * Plantilla y plazo configurados para el último seguimiento (Ajustes →
 * Seguimiento). Lo usan los envíos masivos para reconocer la plantilla en la
 * vista previa y avisar cuántas horas tiene el lead para responder.
 */
export async function plantillaUltimoSeguimientoConfigurada(): Promise<{ templateName: string; templateLang: string; horas: number }> {
  const config = await db.query.followUpConfig.findFirst()
  return { ...(await plantillaUltimoSeguimiento(config)), horas: config?.ultimoSeguimientoHoras ?? ULTIMO_SEGUIMIENTO_HORAS_DEFAULT }
}

function cierreUltimoSeguimiento(desde: Date, config: FollowUpCfg): Date {
  return calcularCierreUltimoSeguimiento(
    desde,
    config?.ultimoSeguimientoHoras ?? ULTIMO_SEGUIMIENTO_HORAS_DEFAULT,
    horarioDe(config),
  )
}

/**
 * Arma todo lo necesario para mandar el último seguimiento sin mandarlo: lo
 * usa el modal (vista previa y por qué no se puede) y el envío. Si no se
 * puede, dice por qué en lugar de lanzar.
 */
export async function prepararUltimoSeguimiento(
  leadId: string,
  vendedorNombre: string | null,
): Promise<PreparacionUltimoSeguimiento> {
  const config = await db.query.followUpConfig.findFirst()
  const { templateName, templateLang } = await plantillaUltimoSeguimiento(config)
  const cierraEl = cierreUltimoSeguimiento(new Date(), config)
  const noDisponible = (motivo: string): PreparacionUltimoSeguimiento => ({ ok: false, motivo, templateName, cierraEl })

  const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, leadId), isNull(leads.deletedAt)) })
  if (!lead) throw new NotFoundError('Lead')
  if (!lead.isOpen) return noDisponible('El lead está cerrado')
  if (lead.followUpReason === REASON_ULTIMO_SEGUIMIENTO && lead.followUpStatus === 'pending') {
    return noDisponible('Ya se mandó el último seguimiento y está esperando respuesta')
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, leadId),
    columns: { id: true, waContactPhone: true },
  })
  if (!conversation?.waContactPhone) return noDisponible('El lead no tiene conversación de WhatsApp')

  // "No tuve respuesta" a alguien que está esperando que le contestemos lo
  // pierde: en el historial 1 de cada 3 últimos seguimientos salió así y el
  // lead se cerró como "sin respuesta" cuando el que no respondía éramos nosotros.
  const recientes = await db.query.messages.findMany({
    where: eq(messages.conversationId, conversation.id),
    orderBy: [desc(messages.sentAt)],
    limit: 60,
    columns: { senderType: true, contentType: true, direction: true, body: true, sentAt: true },
  })
  // Si después del cliente salió una plantilla, se avisa y decide el vendedor.
  let aviso: string | null = null
  if (mensajeClienteSinRespuesta(recientes, config?.respuestasAutomaticasFrases ?? [])) {
    const ultimoCliente = ultimoMensajeAntesDePlantilla(recientes)
    if (ultimoCliente) aviso = textoAvisoSoloPlantilla(ultimoCliente)
    else return noDisponible('El cliente escribió y todavía no le respondimos: contestale antes de mandar el último seguimiento')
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
    return noDisponible(
      `La plantilla "${templateName}" (${templateLang}) no está aprobada en WhatsApp. Cuando Meta la apruebe, sincronizá en Ajustes → WhatsApp → Plantillas.`,
    )
  }

  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, lead.contactId), columns: { name: true } })
  const valores = resolveTemplateVariables(variablesParaChat(tmpl.bodyText, tmpl.variables), {
    clienteNombre: contact?.name ?? undefined,
    vendedorNombre: vendedorNombre ?? undefined,
    productoInteres: lead.productInterest ?? undefined,
  })
  const body = applyTemplateValues(tmpl.bodyText, valores).trim()

  return {
    ok: true,
    lead,
    conversationId: conversation.id,
    waContactPhone: conversation.waContactPhone,
    templateName,
    templateLang,
    valores,
    body,
    cierraEl,
    aviso,
  }
}

/**
 * Manda la plantilla, deja constancia en el chat y programa el cierre.
 * Reemplaza el seguimiento automático pendiente. Desde un envío masivo se
 * pasa `envioMasivoId` para que el mensaje quede marcado con el envío y
 * cuenten los entregados, leídos y respondieron del seguimiento del envío.
 */
export async function enviarUltimoSeguimiento(
  leadId: string,
  user: { id: string; name: string | null },
  opts: { envioMasivoId?: string } = {},
): Promise<{ body: string; cierraEl: Date; messageId: string; conversationId: string }> {
  const prep = await prepararUltimoSeguimiento(leadId, user.name)
  if (!prep.ok) throw new ValidationError(prep.motivo)
  // En un envío masivo nadie lee el aviso caso por caso: ese lead se omite
  if (prep.aviso && opts.envioMasivoId) throw new ValidationError(prep.aviso)
  const { lead, conversationId, waContactPhone, templateName, templateLang, valores, body } = prep

  const waMessageId = await sendTemplateMessage(waContactPhone, templateName, templateLang, buildBodyComponents(valores))

  // El plazo corre desde el envío real (la vista previa se calculó un rato antes)
  const ahora = new Date()
  const config = await db.query.followUpConfig.findFirst()
  const cierraEl = cierreUltimoSeguimiento(ahora, config)

  const [msg] = await db.insert(messages).values({
    conversationId,
    waMessageId,
    direction: 'outbound',
    senderType: 'agent',
    senderId: user.id,
    contentType: 'template',
    body,
    isRead: true,
    sentAt: ahora,
    envioMasivoId: opts.envioMasivoId ?? null,
  }).returning({ id: messages.id })
  await db.insert(messages).values({
    conversationId,
    direction: 'outbound',
    senderType: 'system',
    contentType: 'internal_note',
    body: `Último seguimiento enviado. Si no responde antes del ${formatFechaHoraAR(cierraEl)} pasa a Perdido (Dejó de responder). Si responde, el cierre se cancela solo.`,
    isRead: true,
    sentAt: new Date(ahora.getTime() + 1),
  })
  await db.execute(
    sql`UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ${conversationId}`,
  )

  if (lead.followUpStatus === 'pending' && lead.followUpReason) {
    await db.insert(activityLog).values({
      leadId,
      userId: user.id,
      action: 'follow_up_cancelled',
      metadata: { reason: lead.followUpReason, motivo: 'reemplazado por el último seguimiento' },
    })
  }
  await db.update(leads)
    .set({
      ultimoSeguimientoAt: ahora,
      nextFollowUpAt: cierraEl,
      followUpStatus: 'pending',
      followUpReason: REASON_ULTIMO_SEGUIMIENTO,
      lastContactedAt: ahora,
      updatedAt: ahora,
    })
    .where(eq(leads.id, leadId))
  await db.insert(activityLog).values({
    leadId,
    userId: user.id,
    action: 'follow_up_sent',
    metadata: { reason: REASON_ULTIMO_SEGUIMIENTO, templateName, cierraEl: cierraEl.toISOString() },
  })
  await publishCrmEvent({ type: 'new_message', conversationId, leadId, assignedTo: lead.assignedTo ?? null, direction: 'outbound' })

  return { body, cierraEl, messageId: msg!.id, conversationId }
}

/** Cancela el cierre pendiente del último seguimiento (a mano o porque respondió). */
export async function cancelarUltimoSeguimiento(leadId: string, motivo: string, userId: string | null = null): Promise<boolean> {
  const rows = await db.update(leads)
    .set({ nextFollowUpAt: null, followUpStatus: 'cancelled', updatedAt: new Date() })
    .where(and(eq(leads.id, leadId), eq(leads.followUpStatus, 'pending'), eq(leads.followUpReason, REASON_ULTIMO_SEGUIMIENTO)))
    .returning({ id: leads.id })
  if (rows.length === 0) return false

  await db.insert(activityLog).values({
    leadId,
    userId,
    action: 'follow_up_cancelled',
    metadata: { reason: REASON_ULTIMO_SEGUIMIENTO, motivo },
  })
  return true
}

/**
 * Llegó un mensaje de la persona. Si el lead estaba esperando respuesta al
 * último seguimiento: las respuestas automáticas de negocios no cuentan; con
 * una respuesta real se cancela el cierre y, si el lead está en "Nuevo",
 * vuelve a contestar el bot (en otra etapa la respuesta queda para el vendedor).
 */
export async function manejarRespuestaUltimoSeguimiento(
  leadId: string,
  msg: { tipo: string; texto: string | null },
): Promise<'no_aplica' | 'ignorado' | 'cancelado'> {
  const lead = await db.query.leads.findFirst({
    where: eq(leads.id, leadId),
    columns: { id: true, isOpen: true, stageId: true, followUpReason: true, followUpStatus: true, botEnabled: true, botQualified: true },
  })
  if (!lead || !lead.isOpen || lead.followUpReason !== REASON_ULTIMO_SEGUIMIENTO || lead.followUpStatus !== 'pending') {
    return 'no_aplica'
  }

  if (msg.tipo === 'text') {
    const config = await db.query.followUpConfig.findFirst()
    if (esRespuestaAutomatica(msg.texto, config?.respuestasAutomaticasFrases ?? [])) {
      await db.insert(activityLog).values({
        leadId,
        action: 'note_added',
        metadata: {
          sistema: true,
          motivo: 'respuesta_automatica_ignorada',
          texto: 'Llegó una respuesta automática de negocio: no cuenta, el último seguimiento sigue esperando una respuesta real.',
        },
      })
      return 'ignorado'
    }
  }

  await cancelarUltimoSeguimiento(leadId, 'la persona respondió')

  const stage = await db.query.pipelineStages.findFirst({ where: eq(pipelineStages.id, lead.stageId), columns: { slug: true } })
  if (stage?.slug === 'nuevo' && (!lead.botEnabled || lead.botQualified)) {
    await db.update(leads)
      .set({ botEnabled: true, botQualified: false, updatedAt: new Date() })
      .where(eq(leads.id, leadId))
    await db.insert(activityLog).values({
      leadId,
      action: 'bot_enabled',
      metadata: { motivo: 'respondió al último seguimiento estando en Nuevo' },
    })
  }
  return 'cancelado'
}

/** Venció el plazo: si no hubo respuesta real desde el envío, pasa a Perdido. */
async function procesarCierreUltimoSeguimiento(lead: typeof leads.$inferSelect, config: FollowUpCfg): Promise<void> {
  // Red de seguridad por si el webhook no llegó a cancelar: cualquier mensaje
  // entrante posterior al envío que no sea una respuesta automática lo salva
  if (lead.ultimoSeguimientoAt) {
    const conversation = await db.query.conversations.findFirst({ where: eq(conversations.leadId, lead.id), columns: { id: true } })
    if (conversation) {
      const entrantes = await db.query.messages.findMany({
        where: and(
          eq(messages.conversationId, conversation.id),
          eq(messages.direction, 'inbound'),
          gt(messages.sentAt, lead.ultimoSeguimientoAt),
        ),
        columns: { contentType: true, body: true },
      })
      const frases = config?.respuestasAutomaticasFrases ?? []
      if (entrantes.some((m) => m.contentType !== 'text' || !esRespuestaAutomatica(m.body, frases))) {
        await cancelarUltimoSeguimiento(lead.id, 'la persona respondió')
        return
      }
    }
  }
  await marcarLeadPerdido(lead.id, 'Sin respuesta al último seguimiento', MOTIVO_AUTO_SIN_RESPUESTA)
}

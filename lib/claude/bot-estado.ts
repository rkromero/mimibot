/**
 * Quién maneja la conversación: el bot o una persona del equipo.
 *
 * - Si un vendedor escribió a mano desde la última vez que se prendió el bot,
 *   la charla es suya: el bot se corre (antes de la propuesta y después).
 * - Si un vendedor apagó el bot a mano, ningún automatismo lo vuelve a prender
 *   (antes, mandar la propuesta lo reactivaba aunque estuviera apagado a mano).
 * - Si el bot no pudo contestar (Claude caído), queda nota y aviso: antes el
 *   cliente quedaba sin respuesta y el bot figuraba prendido.
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, leads } from '@/db/schema'
import { publishCrmEvent } from '@/lib/realtime/broker'
import { alertarEquipoBot, dejarNotaInternaBot } from './bot-alertas'

type MensajeHistorial = { senderType: string; contentType: string; sentAt: Date }

/** Última vez que prendieron el bot (al crearse el lead no hay registro: null). */
export async function ultimaActivacionBot(leadId: string): Promise<Date | null> {
  const row = await db.query.activityLog.findFirst({
    where: and(eq(activityLog.leadId, leadId), eq(activityLog.action, 'bot_enabled')),
    orderBy: [desc(activityLog.createdAt)],
    columns: { createdAt: true },
  })
  return row?.createdAt ?? null
}

/**
 * ¿Un vendedor escribió a mano después de `desdeMs`? Solo cuenta texto: las
 * plantillas (apertura, avisos de muestra, último seguimiento, envíos
 * masivos) y los adjuntos son automatismos o botones.
 */
export function vendedorEscribioDesde(history: ReadonlyArray<MensajeHistorial>, desdeMs: number): boolean {
  return history.some((m) => m.senderType === 'agent' && m.contentType === 'text' && m.sentAt.getTime() > desdeMs)
}

/** El último cambio del bot fue un apagado hecho por una persona desde el panel. */
export async function botApagadoPorVendedor(leadId: string): Promise<boolean> {
  const row = await db.query.activityLog.findFirst({
    where: and(eq(activityLog.leadId, leadId), inArray(activityLog.action, ['bot_enabled', 'bot_disabled'])),
    orderBy: [desc(activityLog.createdAt)],
    columns: { action: true, userId: true },
  })
  return row?.action === 'bot_disabled' && row.userId !== null
}

/** Apaga el bot por un automatismo, deja registro y refresca el panel (switch ON/OFF). */
export async function apagarBotSistema(lead: { id: string; assignedTo: string | null; stageId: string }, motivo: string): Promise<void> {
  await db.update(leads).set({ botEnabled: false, updatedAt: new Date() }).where(eq(leads.id, lead.id))
  await db.insert(activityLog).values({ leadId: lead.id, action: 'bot_disabled', metadata: { motivo } })
  await publishCrmEvent({
    type: 'lead_updated',
    leadId: lead.id,
    assignedTo: lead.assignedTo,
    oldAssigned: lead.assignedTo,
    stageId: lead.stageId,
    oldStageId: lead.stageId,
  })
}

/** El vendedor tomó la charla: el bot se corre y lo avisa en el chat. */
export async function cederAlVendedor(
  lead: { id: string; assignedTo: string | null; stageId: string },
  conversationId: string,
  momento: 'calificando' | 'post_propuesta',
): Promise<void> {
  await apagarBotSistema(
    lead,
    momento === 'calificando'
      ? 'el vendedor tomó la conversación mientras el bot calificaba'
      : 'el vendedor tomó la conversación después de la propuesta',
  )
  await dejarNotaInternaBot({
    leadId: lead.id,
    conversationId,
    assignedTo: lead.assignedTo,
    texto:
      'El bot se corrió porque alguien del equipo le escribió al cliente: la charla queda en tus manos. ' +
      'Si querés que el bot la siga él, prendelo de nuevo desde el panel del lead.',
  })
}

/** Claude no respondió: el cliente no puede quedar esperando sin que nadie lo sepa. */
export async function avisarFalloBot(
  lead: { id: string; assignedTo: string | null; contact?: { name: string | null } | null },
  conversationId: string,
  err: unknown,
): Promise<void> {
  const detalle = err instanceof Error ? err.message.slice(0, 160) : 'error desconocido'
  try {
    await dejarNotaInternaBot({
      leadId: lead.id,
      conversationId,
      assignedTo: lead.assignedTo,
      texto: `El bot no pudo responder el último mensaje (${detalle}). Contestale vos; el bot sigue prendido para los próximos.`,
    })
    await alertarEquipoBot({
      conversationId,
      assignedTo: lead.assignedTo,
      titulo: `El bot no pudo responderle a ${lead.contact?.name ?? 'un lead'}`,
      cuerpo: 'Contestale a mano desde el chat.',
    })
  } catch (e) {
    console.error('[bot] tampoco se pudo avisar el fallo del bot:', e)
  }
}

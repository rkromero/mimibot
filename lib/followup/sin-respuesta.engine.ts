/**
 * Alertas al equipo cuando un cliente quedó sin respuesta y cuando un mensaje
 * nuestro no le llegó. Las reglas puras están en `sin-respuesta.ts`.
 *
 * - procesarClientesSinRespuesta(): lo corre el scheduler de seguimientos
 *   (cada 5 min). Por cada lead abierto con el cliente esperando respuesta
 *   deja nota interna + push: a las 3 hs (asignado) y a las 24 hs (urgente).
 *   Cada nivel se avisa una sola vez por tanda de mensajes del cliente.
 * - avisarMensajeNoEntregado(): lo llama el webhook cuando Meta informa que
 *   un mensaje saliente falló (propuesta, plantilla, texto).
 */
import { and, desc, eq, gt, sql } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, messages } from '@/db/schema'
import { alertarEquipoBot, dejarNotaInternaBot } from '@/lib/claude/bot-alertas'
import { OFFSET_ARGENTINA_HORAS } from './indagacion'
import {
  DIAS_MAX_SIN_RESPUESTA,
  HORAS_AVISO_SIN_RESPUESTA,
  descripcionMensajeNoEntregado,
  mensajeClienteSinRespuesta,
  nivelSinRespuesta,
  textoAvisoSinRespuesta,
} from './sin-respuesta'

const MOTIVO_SIN_RESPUESTA = 'cliente_sin_respuesta'
const MOTIVO_NO_ENTREGADO = 'mensaje_no_entregado'

/** Hora local Argentina (0-23). */
function horaAR(d: Date): number {
  return new Date(d.getTime() + OFFSET_ARGENTINA_HORAS * 3600_000).getUTCHours()
}

export async function procesarClientesSinRespuesta(ahora: Date = new Date()): Promise<number> {
  const config = await db.query.followUpConfig.findFirst()
  const desde = config?.horarioDesde ?? 8
  const hasta = config?.horarioHasta ?? 22
  // Los push no salen de noche: lo pendiente se avisa a la mañana
  const h = horaAR(ahora)
  if (h < desde || h >= hasta) return 0

  const limiteViejo = new Date(ahora.getTime() - DIAS_MAX_SIN_RESPUESTA * 86400_000)
  const limiteNuevo = new Date(ahora.getTime() - HORAS_AVISO_SIN_RESPUESTA * 3600_000)

  // Candidatos: leads abiertos cuyo último mensaje del cliente es más nuevo
  // que nuestra última respuesta (texto / adjunto del vendedor o del bot) y
  // sin turno del bot pendiente.
  type Candidato = { conversation_id: string; lead_id: string; assigned_to: string | null; bot_enabled: boolean }
  const filas = await db.execute<Candidato>(sql`
    SELECT c.id AS conversation_id, l.id AS lead_id, l.assigned_to, l.bot_enabled
    FROM conversations c
    JOIN leads l ON l.id = c.lead_id
    WHERE l.is_open AND l.deleted_at IS NULL AND l.bot_responder_desde IS NULL
      AND c.cliente_id IS NULL
      AND c.last_message_at > ${limiteViejo.toISOString()}::timestamptz
      AND EXISTS (
        SELECT 1 FROM messages mi
        WHERE mi.conversation_id = c.id AND mi.direction = 'inbound'
          AND mi.sent_at BETWEEN ${limiteViejo.toISOString()}::timestamptz AND ${limiteNuevo.toISOString()}::timestamptz
          AND mi.sent_at > COALESCE((
            SELECT max(mo.sent_at) FROM messages mo
            WHERE mo.conversation_id = c.id AND mo.direction = 'outbound'
              AND mo.sender_type IN ('agent', 'bot')
              AND mo.content_type NOT IN ('template', 'internal_note')
          ), 'epoch'::timestamp)
      )
    LIMIT 200
  `)

  let avisados = 0
  for (const cand of Array.from(filas as Iterable<Candidato>)) {
    try {
      if (await avisarSiCorresponde(cand, config?.respuestasAutomaticasFrases ?? [], ahora)) avisados++
    } catch (err) {
      console.error('[sin-respuesta] error con el lead', cand.lead_id, err)
    }
  }
  return avisados
}

async function avisarSiCorresponde(
  cand: { conversation_id: string; lead_id: string; assigned_to: string | null; bot_enabled: boolean },
  frases: ReadonlyArray<string>,
  ahora: Date,
): Promise<boolean> {
  const recientes = await db.query.messages.findMany({
    where: and(
      eq(messages.conversationId, cand.conversation_id),
      gt(messages.sentAt, new Date(ahora.getTime() - DIAS_MAX_SIN_RESPUESTA * 86400_000)),
    ),
    orderBy: [desc(messages.sentAt)],
    limit: 60,
    columns: { senderType: true, contentType: true, direction: true, body: true, sentAt: true },
  })
  const pendiente = mensajeClienteSinRespuesta(recientes, frases)
  if (!pendiente) return false
  const nivel = nivelSinRespuesta(pendiente.sentAt, ahora)
  if (!nivel) return false

  const esperaDesde = pendiente.sentAt.toISOString()
  const ya = await db.query.activityLog.findFirst({
    where: and(
      eq(activityLog.leadId, cand.lead_id),
      eq(activityLog.action, 'note_added'),
      sql`${activityLog.metadata}->>'motivo' = ${MOTIVO_SIN_RESPUESTA}`,
      sql`${activityLog.metadata}->>'esperaDesde' = ${esperaDesde}`,
      sql`${activityLog.metadata}->>'nivel' = ${nivel}`,
    ),
    columns: { id: true },
  })
  if (ya) return false

  const horas = (ahora.getTime() - pendiente.sentAt.getTime()) / 3600_000
  await dejarNotaInternaBot({
    leadId: cand.lead_id,
    conversationId: cand.conversation_id,
    assignedTo: cand.assigned_to,
    texto: textoAvisoSinRespuesta(nivel, horas, cand.bot_enabled),
  })
  await db.insert(activityLog).values({
    leadId: cand.lead_id,
    action: 'note_added',
    metadata: { sistema: true, motivo: MOTIVO_SIN_RESPUESTA, nivel, esperaDesde },
  })
  await alertarEquipoBot({
    conversationId: cand.conversation_id,
    // Urgente: sin asignado forzado, así le llega también a admins / gerentes
    assignedTo: nivel === 'urgente' ? null : cand.assigned_to,
    titulo: nivel === 'urgente' ? 'Cliente esperando hace más de un día' : 'Cliente esperando respuesta',
    cuerpo: (pendiente.body ?? 'Mandó un archivo').slice(0, 120),
  })
  return true
}

export async function avisarMensajeNoEntregado(params: {
  leadId: string
  conversationId: string
  assignedTo: string | null
  contentType: string
  body: string | null
  waError: string | null
}): Promise<void> {
  if (params.contentType === 'internal_note') return
  const que = descripcionMensajeNoEntregado(params.contentType, params.body)
  const texto =
    `No le llegó ${que} al cliente${params.waError ? ` (WhatsApp: ${params.waError})` : ''}. ` +
    'Los seguimientos automáticos lo dan por recibido: reenvialo o escribile a mano.'
  await dejarNotaInternaBot({ leadId: params.leadId, conversationId: params.conversationId, assignedTo: params.assignedTo, texto })
  await db.insert(activityLog).values({
    leadId: params.leadId,
    action: 'note_added',
    metadata: { sistema: true, motivo: MOTIVO_NO_ENTREGADO, texto },
  })
  await alertarEquipoBot({
    conversationId: params.conversationId,
    assignedTo: params.assignedTo,
    titulo: 'Un mensaje no le llegó al cliente',
    cuerpo: texto.slice(0, 140),
  })
}

/** ¿La propuesta más reciente que mandamos por WhatsApp no llegó? (tilde rojo) */
export async function ultimaPropuestaNoLlego(conversationId: string): Promise<boolean> {
  const doc = await db.query.messages.findFirst({
    where: and(
      eq(messages.conversationId, conversationId),
      eq(messages.contentType, 'document'),
      sql`${messages.body} ILIKE 'Propuesta PROP-%'`,
    ),
    orderBy: [desc(messages.sentAt)],
    columns: { waStatus: true },
  })
  return doc?.waStatus === 'failed'
}

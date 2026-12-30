/** Identifica el arquetipo del lead con la charla y lo guarda. Ver arquetipo.ts. */
import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { conversations, leads, messages } from '@/db/schema'
import { anthropic, BOT_MODEL, BOT_THINKING } from '@/lib/claude/client'
import { withRetry } from '@/lib/claude/retry'
import { publishCrmEvent } from '@/lib/realtime/broker'
import {
  arquetipoDeCampos, armarEntradaArquetipo, leerRespuestaArquetipo, SYSTEM_ARQUETIPO, type Arquetipo,
} from './arquetipo'

/**
 * Se llama al salir la propuesta. Best-effort: nunca lanza, para no afectar el
 * envío. No toca lo que alguien eligió a mano.
 */
export async function identificarArquetipo(leadId: string): Promise<Arquetipo | null> {
  try {
    const lead = await db.query.leads.findFirst({
      where: eq(leads.id, leadId),
      columns: { empresa: true, customFields: true },
    })
    if (!lead || arquetipoDeCampos(lead.customFields)?.manual) return null

    const conv = await db.query.conversations.findFirst({
      where: eq(conversations.leadId, leadId),
      columns: { id: true },
    })
    if (!conv) return null
    const charla = await db.query.messages.findMany({
      where: eq(messages.conversationId, conv.id),
      columns: { direction: true, contentType: true, body: true },
      orderBy: [asc(messages.sentAt)],
    })
    const entrada = armarEntradaArquetipo({ empresa: lead.empresa, campos: lead.customFields, mensajes: charla })
    if (!entrada) return null

    const respuesta = await withRetry(() =>
      anthropic.messages.create({
        model: BOT_MODEL,
        thinking: BOT_THINKING,
        max_tokens: 300,
        system: SYSTEM_ARQUETIPO,
        messages: [{ role: 'user', content: entrada }],
      }),
    )
    const texto = respuesta.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
    const r = leerRespuestaArquetipo(texto)
    if (!r) {
      console.error('[arquetipo] respuesta con formato inesperado', { leadId })
      return null
    }

    const datos = { arquetipo: r.arquetipo, arquetipoMotivo: r.motivo, arquetipoPor: 'sistema' }
    // La condición evita pisar una corrección hecha mientras se clasificaba
    const [guardado] = await db
      .update(leads)
      .set({ customFields: sql`${leads.customFields} || ${JSON.stringify(datos)}::jsonb` })
      .where(and(eq(leads.id, leadId), sql`${leads.customFields}->>'arquetipoPor' IS DISTINCT FROM 'manual'`))
      .returning({ assignedTo: leads.assignedTo, stageId: leads.stageId })
    if (!guardado) return null

    await publishCrmEvent({
      type: 'lead_updated',
      leadId,
      assignedTo: guardado.assignedTo,
      oldAssigned: guardado.assignedTo,
      stageId: guardado.stageId,
      oldStageId: guardado.stageId,
    })
    return r.arquetipo
  } catch (err) {
    console.error('[arquetipo] no se pudo identificar:', err)
    return null
  }
}

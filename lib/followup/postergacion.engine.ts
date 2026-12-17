/**
 * Pausa por postergación: la persona dijo "en febrero", "después de las
 * fiestas" o "la próxima temporada". Se cortan los seguimientos automáticos
 * y queda un recordatorio de llamada a mediados de esa fecha. Reglas en
 * postergacion.ts.
 */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, conversations, leads } from '@/db/schema'
import { dejarNotaInternaBot } from '@/lib/claude/bot-alertas'
import { formatFechaAR, todayStrAR } from '@/lib/dates'
import { detectarPostergacion, notaPausa, pausaVigente } from './postergacion'

/**
 * Si el mensaje pospone la charla, pausa el lead. Devuelve true si lo pausó
 * (el resto del manejo de la respuesta no corre: no hay que cerrar el lead
 * como perdido por un "más adelante" con fecha).
 */
export async function pausarSiPostergo(leadId: string, texto: string, hoy: string = todayStrAR()): Promise<boolean> {
  const det = detectarPostergacion(texto, hoy)
  if (!det) return false

  const lead = await db.query.leads.findFirst({
    where: eq(leads.id, leadId),
    columns: { id: true, isOpen: true, deletedAt: true, assignedTo: true, recordatorioAt: true, recordatorioPor: true },
  })
  if (!lead || !lead.isOpen || lead.deletedAt) return false

  // Un recordatorio que puso el vendedor para más adelante se respeta.
  const recordatorioManualFuturo = !!lead.recordatorioAt && lead.recordatorioAt > hoy && lead.recordatorioPor !== null
  const fecha = recordatorioManualFuturo ? lead.recordatorioAt! : det.fecha

  await db.update(leads)
    .set({
      nextFollowUpAt: null,
      followUpStatus: 'cancelled',
      ...(recordatorioManualFuturo
        ? {}
        : { recordatorioAt: det.fecha, recordatorioNota: notaPausa(det.frase), recordatorioPor: null }),
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId))

  await db.insert(activityLog).values({
    leadId,
    action: 'follow_up_cancelled',
    metadata: { motivo: 'postergó', frase: det.frase, recordatorioAt: fecha },
  })

  const conv = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, leadId),
    columns: { id: true },
  })
  if (conv) {
    await dejarNotaInternaBot({
      leadId,
      conversationId: conv.id,
      assignedTo: lead.assignedTo,
      texto:
        `Dijo que lo retoma más adelante ("${det.frase}"). Corté los mensajes automáticos ` +
        `y quedó un recordatorio para llamarlo el ${formatFechaAR(fecha)}.`,
    })
  }
  return true
}

/** Re-export para el motor de seguimientos. */
export { pausaVigente }

import { db } from '@/db'
import { messages } from '@/db/schema'
import { and, eq } from 'drizzle-orm'
import { ValidationError } from '@/lib/errors'

/**
 * wamid del mensaje que se quiere citar. Tiene que ser de la misma
 * conversación y haber pasado por WhatsApp (las notas internas y los envíos
 * que fallaron no tienen wamid, así que no se pueden citar).
 */
export async function resolverCita(conversationId: string, messageId: string): Promise<string> {
  const msg = await db.query.messages.findFirst({
    where: and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)),
    columns: { waMessageId: true },
  })
  if (!msg?.waMessageId) throw new ValidationError('Ese mensaje no se puede citar')
  return msg.waMessageId
}

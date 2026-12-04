import { sql } from 'drizzle-orm'
import type { db } from '@/db'

type Ejecutor = Pick<typeof db, 'execute'>

/**
 * Al reasignar un lead, el cliente vinculado lo acompaña.
 *
 * Un lead puede tener un cliente asociado (se crea al mandar la muestra o al
 * convertirlo, o se vincula por teléfono/CUIT). Desde ese momento la
 * conversación se autoriza por el dueño del cliente, no del lead
 * (`canAccessConversacion`). Si sólo se mueve el lead, el agente nuevo ve la
 * tarjeta pero no el chat.
 *
 * Sólo se mueve el cliente que era del dueño anterior del lead o que no tenía
 * dueño: un cliente de cartera de otra persona no se toca.
 * Desasignar el lead (`nuevo = null`) no deja al cliente sin dueño.
 */
export async function moverClienteVinculado(
  ejecutor: Ejecutor,
  params: { leadId: string; anterior: string | null; nuevo: string | null },
): Promise<void> {
  const { leadId, anterior, nuevo } = params
  if (!nuevo || nuevo === anterior) return

  await ejecutor.execute(sql`
    UPDATE clientes
       SET asignado_a = ${nuevo}::uuid, updated_at = now()
     WHERE deleted_at IS NULL
       AND (lead_id = ${leadId}::uuid
            OR id IN (SELECT cliente_id FROM conversations
                       WHERE lead_id = ${leadId}::uuid AND cliente_id IS NOT NULL))
       AND (asignado_a IS NULL ${anterior ? sql`OR asignado_a = ${anterior}::uuid` : sql``})
  `)
}

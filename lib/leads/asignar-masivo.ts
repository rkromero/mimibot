import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, leads, users } from '@/db/schema'
import { ROLES_ASIGNABLES } from '@/lib/assignment'
import { publishCrmEvent } from '@/lib/realtime/broker'
import { ValidationError } from '@/lib/errors'
import { moverClienteVinculado } from '@/lib/leads/mover-cliente-vinculado'

export type LeadAsignacionActual = { id: string; assignedTo: string | null; stageId?: string }

/**
 * Qué leads cambian de dueño: los que existen y no están ya asignados a
 * `destino`. Pura para poder testearla sin base.
 */
export function leadsACambiar(
  actuales: LeadAsignacionActual[],
  destino: string | null,
): LeadAsignacionActual[] {
  return actuales.filter((l) => (l.assignedTo ?? null) !== destino)
}

export type ResultadoAsignacion = {
  /** Leads que cambiaron de asignado */
  asignados: number
  /** Ya estaban asignados a ese agente */
  sinCambios: number
  /** IDs pedidos que no existen */
  noEncontrados: number
}

/**
 * Reasigna varios leads de una vez. Deja el mismo rastro que la asignación
 * individual (PATCH /api/leads/[id]): una fila de activity_log por lead y un
 * evento `lead_updated` para que inbox y pipeline se refresquen en vivo.
 */
export async function asignarLeads(params: {
  leadIds: string[]
  assignedTo: string | null
  actorId: string
}): Promise<ResultadoAsignacion> {
  const { leadIds, assignedTo, actorId } = params

  if (assignedTo) {
    const destino = await db.query.users.findFirst({
      where: and(eq(users.id, assignedTo), eq(users.isActive, true)),
      columns: { id: true, role: true },
    })
    if (!destino || !(ROLES_ASIGNABLES as readonly string[]).includes(destino.role)) {
      throw new ValidationError('El agente elegido no existe, está inactivo o no puede recibir leads')
    }
  }

  const actuales = await db
    .select({ id: leads.id, assignedTo: leads.assignedTo, stageId: leads.stageId })
    .from(leads)
    .where(inArray(leads.id, leadIds))

  const cambian = leadsACambiar(actuales, assignedTo)

  if (cambian.length > 0) {
    const ids = cambian.map((l) => l.id)
    await db.transaction(async (tx) => {
      await tx
        .update(leads)
        .set({ assignedTo, updatedAt: new Date() })
        .where(inArray(leads.id, ids))
      await tx.insert(activityLog).values(
        cambian.map((l) => ({
          leadId: l.id,
          userId: actorId,
          action: assignedTo ? ('assigned' as const) : ('unassigned' as const),
          metadata: { assignedTo, previousAssignee: l.assignedTo, masivo: true },
        })),
      )
      for (const l of cambian) {
        await moverClienteVinculado(tx, { leadId: l.id, anterior: l.assignedTo, nuevo: assignedTo })
      }
    })

    for (const l of cambian) {
      await publishCrmEvent({
        type: 'lead_updated',
        leadId: l.id,
        assignedTo,
        oldAssigned: l.assignedTo,
        stageId: l.stageId ?? '',
        oldStageId: l.stageId ?? '',
      })
    }
  }

  return {
    asignados: cambian.length,
    sinCambios: actuales.length - cambian.length,
    noEncontrados: leadIds.length - actuales.length,
  }
}

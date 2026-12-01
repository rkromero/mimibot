import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { toApiError } from '@/lib/errors'
import { asignarLeadsSchema } from '@/lib/validations/lead'
import { asignarLeads } from '@/lib/leads/asignar-masivo'

/**
 * POST /api/leads/asignar — reasigna varios leads a un agente de una vez.
 * Body: { leadIds: uuid[], assignedTo: uuid | null }
 * Solo admin: igual que la asignación individual, que solo admin puede hacer
 * sobre leads ajenos (canAccessLead).
 */
export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const body: unknown = await req.json().catch(() => null)
    const parsed = asignarLeadsSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
    }

    const resultado = await asignarLeads({
      leadIds: parsed.data.leadIds,
      assignedTo: parsed.data.assignedTo,
      actorId: session.user.id,
    })
    return NextResponse.json({ data: resultado })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { toApiError } from '@/lib/errors'
import { canAccessConversacion } from '@/lib/authz/conversaciones'
import { validateUuidParam } from '@/lib/api/validate-params'
import { pedidoAsistenteSchema } from '@/lib/claude/asistente-reglas'
import { ayudarConCharla } from '@/lib/claude/asistente'

/** POST — resumen o respuesta propuesta. Solo a pedido de una persona; no envía nada. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    const conv = await canAccessConversacion(session.user, id)

    const parsed = pedidoAsistenteSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
    }
    return NextResponse.json({ data: await ayudarConCharla(conv, session.user.name ?? null, parsed.data) })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

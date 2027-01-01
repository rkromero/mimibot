import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { toApiError } from '@/lib/errors'
import { canAccessCliente } from '@/lib/authz/clientes'
import { validateUuidParam } from '@/lib/api/validate-params'
import { OPCIONES_POSPONER } from '@/lib/clientes/recompra'
import { posponerRecompra } from '@/lib/clientes/recompra.service'

const bodySchema = z.object({
  dias: z.number().int().refine((d) => (OPCIONES_POSPONER as readonly number[]).includes(d), 'Plazo inválido'),
})

/** POST { dias } — no volver a avisar por este cliente hasta dentro de esos días. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    await canAccessCliente(session.user, id)

    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
    }
    return NextResponse.json({ data: { hasta: await posponerRecompra(id, parsed.data.dias) } })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

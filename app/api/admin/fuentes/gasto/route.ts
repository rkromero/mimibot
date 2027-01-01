import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { gastoPublicidad } from '@/db/schema'
import { requireAdmin } from '@/lib/authz'
import { toApiError } from '@/lib/errors'
import { gastoSchema } from '@/lib/fuentes/gasto'

/** PUT { mes, canal, monto } — guarda lo gastado en un canal en ese mes (solo admin). */
export async function PUT(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)
    const parsed = gastoSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })

    const { mes, canal, monto } = parsed.data
    const cambios = { monto: String(monto), actualizadoPor: session.user.id, updatedAt: new Date() }
    await db.insert(gastoPublicidad).values({ mes, canal, ...cambios })
      .onConflictDoUpdate({ target: [gastoPublicidad.mes, gastoPublicidad.canal], set: cambios })
    return NextResponse.json({ data: parsed.data })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { cancelarReunion } from '@/lib/calendly/api'
import { respuestaError } from '@/lib/calendly/respuesta-error'

const schema = z.object({
  eventoId: z.string().regex(/^[\w-]{1,100}$/),
  motivo: z.string().trim().max(1000).default(''),
})

/** POST /api/admin/reuniones/cancelar — cancela la reunión en Calendly (solo admin). */
export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const datos = schema.safeParse(await req.json().catch(() => null))
    if (!datos.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 })
    await cancelarReunion(datos.data.eventoId, datos.data.motivo)
    return NextResponse.json({ data: { ok: true } })
  } catch (err) {
    const noSePudo = 'Calendly no pudo cancelarla. Puede que ya esté cancelada o que ya haya pasado.'
    return respuestaError(err, { 400: noSePudo, 404: noSePudo })
  }
}

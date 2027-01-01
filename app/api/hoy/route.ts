import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { toApiError } from '@/lib/errors'
import { datosHoy } from '@/lib/hoy/hoy.service'
import { ROLES_CON_HOY } from '@/lib/authz/roles'

/** GET /api/hoy?alcance=mio|equipo — todo lo que hay para atender hoy, según el rol. */
export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    if (!ROLES_CON_HOY.has(session.user.role)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
    const alcance = req.nextUrl.searchParams.get('alcance') === 'equipo' ? 'equipo' : 'mio'
    return NextResponse.json({ data: await datosHoy(session.user, alcance) })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

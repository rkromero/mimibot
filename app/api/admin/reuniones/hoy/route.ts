import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { calendlyConectado, listarReservas } from '@/lib/calendly/api'
import { respuestaError } from '@/lib/calendly/respuesta-error'
import { addDaysStrAR, parseFechaAR, todayStrAR } from '@/lib/dates'

/** GET /api/admin/reuniones/hoy — cuántas reuniones hay hoy en hora argentina, sin las canceladas (solo admin). */
export async function GET() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    if (!calendlyConectado()) return NextResponse.json({ data: { total: 0 } })
    const reservas = await listarReservas(parseFechaAR(todayStrAR()), parseFechaAR(addDaysStrAR(1)))
    return NextResponse.json({ data: { total: reservas.filter((r) => r.estado === 'activa').length } })
  } catch (err) {
    return respuestaError(err)
  }
}

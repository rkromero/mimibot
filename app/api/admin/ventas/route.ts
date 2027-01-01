import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { parseFechaAR, todayStrAR } from '@/lib/dates'
import { toApiError } from '@/lib/errors'
import { informeVentas } from '@/lib/ventas/informe'

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)))
const querySchema = z.object({ desde: fecha, hasta: fecha }).refine((q) => q.desde <= q.hasta)

/** GET /api/admin/ventas?desde&hasta — embudo, pronóstico y motivos de pérdida (solo admin). */
export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const q = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!q.success) return NextResponse.json({ error: 'Período inválido' }, { status: 400 })
    const hasta = new Date(parseFechaAR(q.data.hasta).getTime() + 86_400_000)
    const inicioMes = parseFechaAR(`${todayStrAR().slice(0, 7)}-01`)
    return NextResponse.json({ data: await informeVentas(parseFechaAR(q.data.desde), hasta, inicioMes) })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

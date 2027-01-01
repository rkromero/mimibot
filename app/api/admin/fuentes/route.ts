import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { parseFechaAR } from '@/lib/dates'
import { toApiError } from '@/lib/errors'
import { noAntesDeFuentes } from '@/lib/fuentes/desde'
import { informeFuentes } from '@/lib/fuentes/informe'

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)))
const querySchema = z.object({ desde: fecha, hasta: fecha }).refine((q) => q.desde <= q.hasta)

/** GET /api/admin/fuentes?desde=YYYY-MM-DD&hasta=YYYY-MM-DD — conversión por fuente (solo admin). */
export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const q = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!q.success) return NextResponse.json({ error: 'Período inválido' }, { status: 400 })

    const hasta = new Date(parseFechaAR(q.data.hasta).getTime() + 86_400_000)
    const desde = noAntesDeFuentes(q.data.desde)
    return NextResponse.json({ data: await informeFuentes(parseFechaAR(desde), hasta, { desde, hasta: q.data.hasta }) })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

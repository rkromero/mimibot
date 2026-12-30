import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { horariosLibres, tipoReunion, type Pregunta } from '@/lib/calendly/api'
import { respuestaError } from '@/lib/calendly/respuesta-error'
import { parseFechaAR } from '@/lib/dates'

const DIA_MS = 86_400_000
const diaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)))

export type RespuestaHorarios = { horarios: string[]; preguntas: Pregunta[] }

/** GET /api/admin/reuniones/horarios?dia=YYYY-MM-DD — horarios libres de ese día y preguntas de la agenda (solo admin). */
export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const dia = diaSchema.safeParse(req.nextUrl.searchParams.get('dia'))
    if (!dia.success) return NextResponse.json({ error: 'Día inválido' }, { status: 400 })
    const desde = parseFechaAR(dia.data)
    const tipo = await tipoReunion()
    const horarios = await horariosLibres(tipo.uri, desde, new Date(desde.getTime() + DIA_MS))
    return NextResponse.json({ data: { horarios, preguntas: tipo.preguntas } satisfies RespuestaHorarios })
  } catch (err) {
    return respuestaError(err, { 404: 'No encuentro la reunión "reunion" en Calendly. Fijate que siga activa.' })
  }
}

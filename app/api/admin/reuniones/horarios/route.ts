import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { horariosLibres, tipoReunion, type Pregunta } from '@/lib/calendly/api'
import { respuestaError } from '@/lib/calendly/respuesta-error'

const DIA_MS = 86_400_000
const DIAS = 31 // lo máximo que acepta Calendly por consulta

export type RespuestaHorarios = { horarios: string[]; preguntas: Pregunta[] }

/** GET /api/admin/reuniones/horarios — horarios libres del próximo mes y preguntas de la agenda (solo admin). */
export async function GET() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const ahora = Date.now()
    const tipo = await tipoReunion()
    const horarios = await horariosLibres(tipo.uri, new Date(ahora), new Date(ahora + DIAS * DIA_MS))
    return NextResponse.json({ data: { horarios, preguntas: tipo.preguntas } satisfies RespuestaHorarios })
  } catch (err) {
    return respuestaError(err, { 404: 'No encuentro la reunión "reunion" en Calendly. Fijate que siga activa.' })
  }
}

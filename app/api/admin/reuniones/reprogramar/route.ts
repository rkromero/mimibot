import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { buscarReserva, cancelarReunion, crearReunion } from '@/lib/calendly/api'
import { ERRORES_AL_AGENDAR, respuestaError } from '@/lib/calendly/respuesta-error'
import { respuestasSchema } from '@/lib/calendly/respuestas-schema'
import { formatFechaHoraAR } from '@/lib/dates'
import { leadsDeReservas } from '@/lib/leads/reunion'

const schema = z.object({
  eventoId: z.string().regex(/^[\w-]{1,100}$/),
  uri: z.string().min(1).max(500),
  inicio: z.string().datetime(),
  respuestas: respuestasSchema,
})

/**
 * POST /api/admin/reuniones/reprogramar — cambia el horario (solo admin).
 * La API de Calendly no lo permite: se agenda la nueva y recién después se
 * cancela la anterior, así la persona nunca se queda sin reunión.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const datos = schema.safeParse(await req.json().catch(() => null))
    if (!datos.success) return NextResponse.json({ error: 'Revisá el horario y las respuestas.' }, { status: 400 })
    const { eventoId, uri, inicio, respuestas } = datos.data

    const reserva = await buscarReserva(eventoId, uri)
    if (!reserva) return NextResponse.json({ error: 'Esa reunión ya no está activa. Actualizá la página.' }, { status: 409 })
    const leadId = (await leadsDeReservas([uri])).get(uri)
    await crearReunion({ ...reserva, inicio, respuestas, anteriorUri: uri, leadId })

    try {
      await cancelarReunion(eventoId, `Cambiamos el horario: ahora es el ${formatFechaHoraAR(inicio)} (hora de Argentina). Te llega otra invitación con el link nuevo.`)
    } catch (err) {
      console.error('[calendly] quedó sin cancelar la reunión anterior:', eventoId, err)
      return NextResponse.json({ data: { anteriorCancelada: false } })
    }
    return NextResponse.json({ data: { anteriorCancelada: true } })
  } catch (err) {
    return respuestaError(err, ERRORES_AL_AGENDAR)
  }
}

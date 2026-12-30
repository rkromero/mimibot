import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { calendlyConectado, crearReunion, listarReservas, type Reserva } from '@/lib/calendly/api'
import { respuestaError } from '@/lib/calendly/respuesta-error'
import { leadsDeReservas, sincronizarReservas } from '@/lib/leads/reunion'

const DIA_MS = 86_400_000

export type Reunion = Omit<Reserva, 'leadId'> & { leadId: string | null }
export type RespuestaReuniones = { conectado: boolean; reuniones: Reunion[] }

/** GET /api/admin/reuniones — reservas de Calendly, de 30 días atrás a 90 adelante (solo admin). */
export async function GET() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    if (!calendlyConectado()) {
      return NextResponse.json({ data: { conectado: false, reuniones: [] } satisfies RespuestaReuniones })
    }

    await sincronizarReservas()
    const reservas = await listarReservas(new Date(Date.now() - 30 * DIA_MS), new Date(Date.now() + 90 * DIA_MS))
    const enLeads = await leadsDeReservas(reservas.map((r) => r.uri))
    const reuniones = reservas.map((r) => ({ ...r, leadId: enLeads.get(r.uri) ?? null }))
    return NextResponse.json({ data: { conectado: true, reuniones } satisfies RespuestaReuniones })
  } catch (err) {
    return respuestaError(err)
  }
}

const nuevaSchema = z.object({
  inicio: z.string().datetime(),
  nombre: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(200),
  respuestas: z.array(z.object({
    pregunta: z.string().max(500),
    respuesta: z.string().trim().min(1).max(2000),
    posicion: z.number().int().min(0),
  })).max(10),
})

/** POST /api/admin/reuniones — agenda una reunión en Calendly (solo admin). */
export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const datos = nuevaSchema.safeParse(await req.json().catch(() => null))
    if (!datos.success) return NextResponse.json({ error: 'Revisá el nombre, el mail y el horario.' }, { status: 400 })
    await crearReunion(datos.data)
    return NextResponse.json({ data: { ok: true } }, { status: 201 })
  } catch (err) {
    return respuestaError(err, {
      400: 'Calendly no aceptó la reunión. Puede que ese horario ya se haya ocupado: elegí otro.',
      timeout: 'Calendly no respondió a tiempo. Antes de probar de nuevo, fijate si la reunión ya aparece en la lista.',
    })
  }
}

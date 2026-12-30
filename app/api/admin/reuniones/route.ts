import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { CalendlyError, calendlyConectado, listarReservas, type Reserva } from '@/lib/calendly/api'
import { toApiError } from '@/lib/errors'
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
    if (err instanceof CalendlyError || (err instanceof Error && err.name === 'TimeoutError')) {
      console.error('[calendly]', err)
      const rechazado = err instanceof CalendlyError && (err.status === 401 || err.status === 403)
      return NextResponse.json({
        error: rechazado
          ? 'Calendly rechazó la clave. Hay que crear una nueva y cargarla en Railway.'
          : 'Calendly no responde. Probá de nuevo en un minuto.',
      }, { status: 502 })
    }
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

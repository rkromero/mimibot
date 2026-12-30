import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { canAccessCliente } from '@/lib/authz/clientes'
import { toApiError } from '@/lib/errors'
import { cotizacionInputSchema } from '@/lib/validations/cotizador'
import { crearPropuestaCliente, listarPropuestasCliente } from '@/lib/cotizador/propuestas.service'
import { validateUuidParam } from '@/lib/api/validate-params'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    await canAccessCliente(session.user, id)

    const data = await listarPropuestasCliente(id)
    return NextResponse.json({ data })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    // Ventas su cartera, gerente su territorio, admin todos
    await canAccessCliente(session.user, id)

    const body: unknown = await req.json()
    const parsed = cotizacionInputSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
    }

    const propuesta = await crearPropuestaCliente(id, parsed.data, session.user.id)
    return NextResponse.json({ data: propuesta }, { status: 201 })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

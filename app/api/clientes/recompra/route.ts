import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { toApiError } from '@/lib/errors'
import { listarRecompras } from '@/lib/clientes/recompra.service'

/** Clientes del usuario a los que les toca volver a pedir (popup al abrir el sistema). */
export async function GET() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    return NextResponse.json({ data: await listarRecompras(session.user) })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

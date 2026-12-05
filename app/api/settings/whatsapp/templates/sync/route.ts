import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { withAdminAuth } from '@/lib/authz'
import { toApiError } from '@/lib/errors'
import { sincronizarPlantillas } from '@/lib/whatsapp/templates-sync'

/** Sincroniza las plantillas locales con Meta (ver lib/whatsapp/templates-sync.ts). */
export async function POST() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    return withAdminAuth(async () => {
      const data = await sincronizarPlantillas(session.user.id)
      return NextResponse.json({ data })
    }, session.user)
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

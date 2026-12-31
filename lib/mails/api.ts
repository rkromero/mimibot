/** Lo que se repite en las rutas de mails: sesión de admin, validación y errores. */
import { NextResponse } from 'next/server'
import type { z } from 'zod'
import { auth } from '@/lib/auth'
import type { Session } from 'next-auth'
import { canAccessLead, requireAdmin } from '@/lib/authz'
import { toApiError, ValidationError } from '@/lib/errors'

type SessionUser = Session['user']

async function conSesion(fn: (user: SessionUser) => Promise<unknown>): Promise<NextResponse> {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    return NextResponse.json({ data: (await fn(session.user)) ?? null })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export const comoAdmin = (fn: (user: SessionUser) => Promise<unknown>) =>
  conSesion(async (user) => {
    requireAdmin(user)
    return fn(user)
  })

/** Admin o quien tiene asignado el lead. */
export const conAccesoAlLead = (leadId: string, fn: (user: SessionUser) => Promise<unknown>) =>
  conSesion(async (user) => {
    await canAccessLead(user, uuid(leadId))
    return fn(user)
  })

export async function leerCuerpo<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<z.output<S>> {
  const r = schema.safeParse(await req.json().catch(() => null))
  if (!r.success) throw new ValidationError(r.error.issues[0]?.message ?? 'Datos inválidos')
  return r.data
}

export function uuid(id: string): string {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new ValidationError('Identificador inválido')
  return id
}

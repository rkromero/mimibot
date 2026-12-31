import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { mailCadenas } from '@/db/schema'
import { NotFoundError } from '@/lib/errors'
import { comoAdmin, leerCuerpo, uuid } from '@/lib/mails/api'
import { candidatosCadena, inscribirActuales } from '@/lib/mails/inscripciones'

type Ctx = { params: Promise<{ id: string }> }

/** Leads de antes de activar la cadena que podrían sumarse. */
export const GET = (_req: Request, { params }: Ctx) => comoAdmin(async () => {
  const c = await db.query.mailCadenas.findFirst({ where: eq(mailCadenas.id, uuid((await params).id)) })
  if (!c) throw new NotFoundError('Cadena')
  return candidatosCadena(c, null)
})

export const POST = (req: Request, { params }: Ctx) => comoAdmin(async () => {
  const { desdeDia } = await leerCuerpo(req, z.object({ desdeDia: z.number().int().min(0).max(1095).default(0) }))
  return { sumados: await inscribirActuales(uuid((await params).id), desdeDia) }
})

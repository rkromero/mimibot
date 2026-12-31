import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { mails } from '@/db/schema'
import { NotFoundError } from '@/lib/errors'
import { comoAdmin, leerCuerpo, uuid } from '@/lib/mails/api'
import { mailSchema } from '@/lib/mails/contenido'
import { archivarMail, guardarMail } from '@/lib/mails/gestion'

type Ctx = { params: Promise<{ id: string }> }

export const GET = (_req: Request, { params }: Ctx) => comoAdmin(async () => {
  const m = await db.query.mails.findFirst({ where: eq(mails.id, uuid((await params).id)) })
  if (!m) throw new NotFoundError('Mail')
  return m
})

export const PUT = (req: Request, { params }: Ctx) => comoAdmin(async () => ({
  id: await guardarMail(uuid((await params).id), await leerCuerpo(req, mailSchema)),
}))

export const DELETE = (_req: Request, { params }: Ctx) => comoAdmin(async () => archivarMail(uuid((await params).id)))

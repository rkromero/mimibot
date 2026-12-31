import { z } from 'zod'
import { comoAdmin, leerCuerpo, uuid } from '@/lib/mails/api'
import { activarCadena, archivarCadena, cadenaSchema, guardarCadena } from '@/lib/mails/gestion'

type Ctx = { params: Promise<{ id: string }> }

export const PUT = (req: Request, { params }: Ctx) => comoAdmin(async () => ({
  id: await guardarCadena(uuid((await params).id), await leerCuerpo(req, cadenaSchema)),
}))

export const PATCH = (req: Request, { params }: Ctx) => comoAdmin(async () => {
  const { activa } = await leerCuerpo(req, z.object({ activa: z.boolean() }))
  await activarCadena(uuid((await params).id), activa)
})

export const DELETE = (_req: Request, { params }: Ctx) => comoAdmin(async () => archivarCadena(uuid((await params).id)))

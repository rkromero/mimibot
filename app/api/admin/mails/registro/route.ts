import { ValidationError } from '@/lib/errors'
import { comoAdmin } from '@/lib/mails/api'
import { filtroRegistroSchema, listarEnvios } from '@/lib/mails/registro'

export const GET = (req: Request) => comoAdmin(async () => {
  const r = filtroRegistroSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!r.success) throw new ValidationError('Filtro inválido')
  return listarEnvios(r.data)
})

import { z } from 'zod'
import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { candidatosCampana, filtrosCampanaSchema } from '@/lib/mails/campanas'

const schema = z.object({ filtros: filtrosCampanaSchema, mailId: z.string().uuid().nullable().default(null) })

export const POST = (req: Request) => comoAdmin(async () => {
  const d = await leerCuerpo(req, schema)
  return candidatosCampana(d.filtros, d.mailId)
})

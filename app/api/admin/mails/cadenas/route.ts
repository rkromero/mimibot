import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { cadenaSchema, guardarCadena, listarCadenas } from '@/lib/mails/gestion'
import { asegurarSemilla } from '@/lib/mails/semilla'

export const GET = () => comoAdmin(async () => {
  await asegurarSemilla()
  return listarCadenas()
})

export const POST = (req: Request) => comoAdmin(async () => ({ id: await guardarCadena(null, await leerCuerpo(req, cadenaSchema)) }))

import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { mailSchema } from '@/lib/mails/contenido'
import { armarMail } from '@/lib/mails/render'

/** Arma el mail tal como lo vería un lead de ejemplo, sin guardar nada. */
export const POST = (req: Request) => comoAdmin(async () => {
  const d = await leerCuerpo(req, mailSchema)
  return { html: armarMail(d, { baseUrl: '', nombre: 'Martina', empresa: 'Dulces del Sur', urlBaja: '#' }).html }
})

import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { mailSchema } from '@/lib/mails/contenido'
import { guardarMail, listarMails } from '@/lib/mails/gestion'
import { asegurarSemilla } from '@/lib/mails/semilla'

export const GET = () => comoAdmin(async () => {
  await asegurarSemilla()
  return listarMails()
})

export const POST = (req: Request) => comoAdmin(async () => ({ id: await guardarMail(null, await leerCuerpo(req, mailSchema)) }))

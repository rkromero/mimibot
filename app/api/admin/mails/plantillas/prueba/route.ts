import { Resend } from 'resend'
import { z } from 'zod'
import { ValidationError } from '@/lib/errors'
import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { faltaParaEnviar, leerConfig, urlPublica } from '@/lib/mails/config'
import { mailSchema } from '@/lib/mails/contenido'
import { armarMail } from '@/lib/mails/render'
import { emailValido } from '@/lib/mails/reglas'

const schema = z.object({ para: z.string().trim().refine(emailValido, 'Dirección de mail inválida'), mail: mailSchema })

/** Manda una prueba a una dirección. No queda en el registro ni cuenta aperturas. */
export const POST = (req: Request) => comoAdmin(async (user) => {
  const { para, mail } = await leerCuerpo(req, schema)
  const cfg = await leerConfig()
  const falta = faltaParaEnviar(cfg)
  if (falta.length) throw new ValidationError(`Todavía no se puede mandar: ${falta[0]!.toLowerCase()}`)
  const base = urlPublica()
  const m = armarMail(mail, { baseUrl: base, nombre: user.name ?? null, urlBaja: base })
  const { error } = await new Resend(process.env['RESEND_API_KEY']).emails.send({
    from: `${cfg.remitenteNombre.replace(/[<>"\r\n]/g, '')} <${cfg.remitenteEmail}>`,
    to: para,
    ...(emailValido(cfg.responderA) ? { replyTo: cfg.responderA } : {}),
    subject: `[Prueba] ${m.asunto}`,
    html: m.html,
    text: m.texto,
  })
  if (error) throw new ValidationError(`Resend no lo aceptó: ${error.message}`)
})

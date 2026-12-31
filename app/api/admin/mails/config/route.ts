import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { mailConfig } from '@/db/schema'
import { ValidationError } from '@/lib/errors'
import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { faltaParaEnviar, leerConfig, urlPublica } from '@/lib/mails/config'
import { enviadosHoy } from '@/lib/mails/motor'
import { emailValido } from '@/lib/mails/reglas'

const mailOVacio = z.string().trim().toLowerCase().max(200).refine((e) => e === '' || emailValido(e), 'Dirección de mail inválida')
const schema = z.object({
  activo: z.boolean(),
  remitenteNombre: z.string().trim().min(1, 'Poné el nombre de quien envía').max(80),
  remitenteEmail: mailOVacio,
  responderA: mailOVacio,
  topeDiario: z.number().int().min(1).max(5000),
  horaDesde: z.number().int().min(0).max(23),
  horaHasta: z.number().int().min(1).max(24),
  finDeSemana: z.boolean(),
}).partial()

async function estado() {
  const c = await leerConfig()
  return {
    ...c,
    falta: faltaParaEnviar(c),
    avisos: !!process.env['RESEND_WEBHOOK_SECRET'],
    urlAvisos: `${urlPublica()}/api/mails/webhook`,
    enviadosHoy: await enviadosHoy(),
  }
}

export const GET = () => comoAdmin(estado)

export const PATCH = (req: Request) => comoAdmin(async () => {
  const d = await leerCuerpo(req, schema)
  const c = { ...(await leerConfig()), ...d }
  if (c.horaHasta <= c.horaDesde) throw new ValidationError('La hora de fin tiene que ser mayor que la de inicio')
  if (d.activo && faltaParaEnviar(c).length) throw new ValidationError('Todavía falta configurar algo antes de activar los envíos')
  await db.update(mailConfig).set({ ...d, updatedAt: new Date() }).where(eq(mailConfig.id, 1))
  return estado()
})

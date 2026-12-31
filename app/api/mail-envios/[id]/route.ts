import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { leads, mailEnvios, mails, contacts } from '@/db/schema'
import { NotFoundError } from '@/lib/errors'
import { conAccesoAlLead, uuid } from '@/lib/mails/api'
import { urlPublica } from '@/lib/mails/config'
import { contenidoSchema } from '@/lib/mails/contenido'
import { armarMail } from '@/lib/mails/render'

/** El mail tal como salió, o como va a salir si todavía está en la cola. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [e] = /^[0-9a-f-]{36}$/i.test(id)
    ? await db
        .select({ envio: mailEnvios, mail: mails, nombre: contacts.name, empresa: leads.empresa })
        .from(mailEnvios)
        .innerJoin(mails, eq(mails.id, mailEnvios.mailId))
        .innerJoin(leads, eq(leads.id, mailEnvios.leadId))
        .innerJoin(contacts, eq(contacts.id, leads.contactId))
        .where(eq(mailEnvios.id, uuid(id)))
    : []
  return conAccesoAlLead(e?.envio.leadId ?? id, async () => {
    if (!e) throw new NotFoundError('Mail')
    if (!e.envio.html) {
      const m = armarMail(
        { ...e.mail, contenido: contenidoSchema.parse(e.mail.contenido) },
        { baseUrl: '', nombre: e.nombre, empresa: e.empresa, urlBaja: '#' },
      )
      return { asunto: m.asunto, html: m.html }
    }
    // Sin los enlaces de seguimiento: mirarlo desde el CRM no cuenta como clic
    const base = urlPublica()
    const html = e.envio.enlaces
      .reduceRight((h, destino, n) => h.replaceAll(`/api/mails/c/${e.envio.id}/${n}"`, `¤${destino.replace(/&/g, '&amp;')}"`), e.envio.html)
      .replace(/href="[^"]*¤/g, 'href="')
      .replaceAll(`${base}/api/mails/baja/${e.envio.id}`, '#')
    return { asunto: e.envio.asunto, html }
  })
}

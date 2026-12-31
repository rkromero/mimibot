import { and, asc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { mailCadenas, mails } from '@/db/schema'
import { conAccesoAlLead, leerCuerpo } from '@/lib/mails/api'
import { leerConfig } from '@/lib/mails/config'
import { inscribirAMano, pausarOReanudar } from '@/lib/mails/inscripciones'
import { encolarAMano } from '@/lib/mails/motor'
import { mailsDelLead } from '@/lib/mails/registro'

type Ctx = { params: Promise<{ id: string }> }

const accionSchema = z.discriminatedUnion('accion', [
  z.object({ accion: z.enum(['pausar', 'reanudar', 'sacar']) }),
  z.object({ accion: z.literal('inscribir'), cadenaId: z.string().uuid() }),
  z.object({ accion: z.literal('mandar'), mailId: z.string().uuid() }),
])

/** Mails del lead. Con ?opciones=1 suma las cadenas y los mails para elegir. */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params
  return conAccesoAlLead(id, async () => {
    const datos = { ...(await mailsDelLead(id)), activo: (await leerConfig()).activo }
    if (!new URL(req.url).searchParams.has('opciones')) return datos
    const [cadenas, lista] = await Promise.all([
      db.select({ id: mailCadenas.id, nombre: mailCadenas.nombre }).from(mailCadenas)
        .where(and(isNull(mailCadenas.archivadaAt), eq(mailCadenas.activa, true))).orderBy(asc(mailCadenas.orden)),
      db.select({ id: mails.id, nombre: mails.nombre }).from(mails).where(isNull(mails.archivadoAt)).orderBy(asc(mails.nombre)),
    ])
    return { ...datos, opciones: { cadenas, mails: lista } }
  })
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params
  return conAccesoAlLead(id, async (user) => {
    const d = await leerCuerpo(req, accionSchema)
    if (d.accion === 'inscribir') await inscribirAMano(id, d.cadenaId)
    else if (d.accion === 'mandar') await encolarAMano(id, d.mailId, user.id)
    else await pausarOReanudar(id, d.accion)
  })
}

/** Lo que pasa con un mail después de mandarlo: entrega, apertura, clic, rebote y baja. */
import { createHmac, timingSafeEqual } from 'crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { contacts, leads, mailBajas, mailEnvios, mailInscripciones } from '@/db/schema'
import { bajasEntre, detenerInscripciones } from './inscripciones'
import { normalizarEmail } from './reglas'

const esUuid = (s: string) => z.string().uuid().safeParse(s).success

export async function registrarApertura(envioId: string): Promise<void> {
  if (!esUuid(envioId)) return
  await db
    .update(mailEnvios)
    .set({ aperturas: sql`${mailEnvios.aperturas} + 1`, abiertoAt: sql`coalesce(${mailEnvios.abiertoAt}, now())` })
    .where(eq(mailEnvios.id, envioId))
}

/** Suma el clic y devuelve a dónde ir. Solo enlaces que iban en ese mail. */
export async function registrarClic(envioId: string, n: number, contar: boolean): Promise<string | null> {
  if (!esUuid(envioId)) return null
  const e = await db.query.mailEnvios.findFirst({ where: eq(mailEnvios.id, envioId), columns: { enlaces: true } })
  const destino = e?.enlaces[n]
  if (!destino) return null
  if (contar) {
    await db
      .update(mailEnvios)
      .set({
        clics: sql`${mailEnvios.clics} + 1`,
        clicAt: sql`coalesce(${mailEnvios.clicAt}, now())`,
        // Quien toca un enlace lo abrió, aunque su correo haya bloqueado las imágenes
        abiertoAt: sql`coalesce(${mailEnvios.abiertoAt}, now())`,
      })
      .where(eq(mailEnvios.id, envioId))
  }
  return destino
}

export async function estadoBaja(envioId: string): Promise<{ email: string; yaDeBaja: boolean } | null> {
  if (!esUuid(envioId)) return null
  const e = await db.query.mailEnvios.findFirst({ where: eq(mailEnvios.id, envioId), columns: { email: true } })
  if (!e) return null
  return { email: e.email, yaDeBaja: (await bajasEntre([e.email])).has(e.email) }
}

/** No se le escribe más a esa dirección: sale de su cadena y de lo que estaba por salir. */
export async function darDeBaja(emailCrudo: string, motivo: 'baja' | 'rebote' | 'spam'): Promise<void> {
  const email = normalizarEmail(emailCrudo)
  await db.insert(mailBajas).values({ email, motivo }).onConflictDoNothing()
  const suyos = await db
    .select({ id: leads.id })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(sql`lower(trim(${contacts.email})) = ${email}`)
  if (suyos.length === 0) return
  const ids = suyos.map((l) => l.id)
  const texto = { baja: 'Se dio de baja', rebote: 'El mail rebotó', spam: 'Lo marcó como spam' }[motivo]
  await detenerInscripciones(inArray(mailInscripciones.leadId, ids), texto)
  await db
    .update(mailEnvios)
    .set({ estado: 'cancelado', motivo: texto })
    .where(and(inArray(mailEnvios.leadId, ids), eq(mailEnvios.estado, 'pendiente')))
}

/** Firma de los avisos de Resend (formato Svix). */
export function firmaValida(
  secreto: string,
  h: { id: string | null; timestamp: string | null; firma: string | null },
  cuerpo: string,
  ahora = Date.now(),
): boolean {
  if (!h.id || !h.timestamp || !h.firma) return false
  const t = Number(h.timestamp)
  if (!Number.isFinite(t) || Math.abs(ahora / 1000 - t) > 300) return false
  const clave = Buffer.from(secreto.replace(/^whsec_/, ''), 'base64')
  const esperada = createHmac('sha256', clave).update(`${h.id}.${h.timestamp}.${cuerpo}`).digest()
  return h.firma.split(' ').some((f) => {
    const [version, valor] = f.split(',')
    if (version !== 'v1' || !valor) return false
    const recibida = Buffer.from(valor, 'base64')
    return recibida.length === esperada.length && timingSafeEqual(recibida, esperada)
  })
}

const avisoSchema = z.object({
  type: z.string(),
  data: z.object({
    email_id: z.string(),
    bounce: z.object({ type: z.string().optional(), message: z.string().optional() }).passthrough().optional(),
    failed: z.object({ reason: z.string().optional() }).passthrough().optional(),
    tags: z.union([z.record(z.string()), z.array(z.object({ name: z.string(), value: z.string() }))]).optional(),
  }).passthrough(),
})

/** Aplica un aviso de Resend. Las aperturas y clics los cuenta el CRM, no Resend. */
export async function aplicarAviso(crudo: unknown): Promise<void> {
  const r = avisoSchema.safeParse(crudo)
  if (!r.success) return
  const { type, data } = r.data
  const etiqueta = Array.isArray(data.tags) ? data.tags.find((t) => t.name === 'envio')?.value : data.tags?.['envio']
  const cond = etiqueta && esUuid(etiqueta) ? eq(mailEnvios.id, etiqueta) : eq(mailEnvios.resendId, data.email_id)
  const envio = await db.query.mailEnvios.findFirst({ where: cond, columns: { id: true, email: true } })
  if (!envio) return
  const suyo = eq(mailEnvios.id, envio.id)

  switch (type) {
    case 'email.delivered':
      await db
        .update(mailEnvios)
        .set({ entregadoAt: sql`coalesce(${mailEnvios.entregadoAt}, now())`, estado: 'entregado' })
        // Los avisos pueden llegar desordenados: un rebote o spam no se pisa
        .where(and(suyo, inArray(mailEnvios.estado, ['pendiente', 'enviado'])))
      return
    case 'email.bounced':
    case 'email.suppressed': {
      const motivo = data.bounce?.message ?? 'La dirección no recibe mails'
      await db.update(mailEnvios).set({ estado: 'rebotado', motivo: motivo.slice(0, 300) }).where(suyo)
      // Casilla llena o servidor caído es pasajero: se puede volver a probar
      const pasajero = data.bounce?.type !== undefined && data.bounce.type !== 'Permanent'
      if (!pasajero) await darDeBaja(envio.email, 'rebote')
      return
    }
    case 'email.complained':
      await db.update(mailEnvios).set({ estado: 'spam', motivo: 'Lo marcó como spam' }).where(suyo)
      await darDeBaja(envio.email, 'spam')
      return
    case 'email.failed':
      await db.update(mailEnvios).set({ estado: 'fallido', motivo: (data.failed?.reason ?? 'No se pudo entregar').slice(0, 300) }).where(suyo)
  }
}

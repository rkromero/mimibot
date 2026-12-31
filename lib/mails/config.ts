/** Ajustes de los mails y qué falta para poder mandar. */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { mailConfig } from '@/db/schema'
import { emailValido } from './reglas'

export type ConfigMails = typeof mailConfig.$inferSelect

export async function leerConfig(): Promise<ConfigMails> {
  const c = await db.query.mailConfig.findFirst({ where: eq(mailConfig.id, 1) })
  if (c) return c
  await db.insert(mailConfig).values({ id: 1 }).onConflictDoNothing()
  return (await db.query.mailConfig.findFirst({ where: eq(mailConfig.id, 1) }))!
}

/** Dirección pública del CRM: de ahí salen imágenes, enlaces y la baja. */
export function urlPublica(): string {
  const dominio = process.env['RAILWAY_PUBLIC_DOMAIN']
  const u = process.env['MAILS_BASE_URL'] || process.env['NEXTAUTH_URL'] || (dominio ? `https://${dominio}` : '')
  return u.replace(/\/+$/, '')
}

/** Lo que falta para poder mandar; vacío = listo. */
export function faltaParaEnviar(c: Pick<ConfigMails, 'remitenteEmail'>): string[] {
  const f: string[] = []
  if (!process.env['RESEND_API_KEY']) f.push('Cargar la clave de Resend en Railway (RESEND_API_KEY)')
  if (!emailValido(c.remitenteEmail)) f.push('Poner la dirección desde la que salen los mails')
  if (!urlPublica()) f.push('Configurar la dirección pública del CRM (NEXTAUTH_URL)')
  return f
}

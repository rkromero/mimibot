/** Alta y edición de mails y cadenas desde Operación → Mails. */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { mailCadenas, mailEnvios, mailInscripciones, mailPasos, mails } from '@/db/schema'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import { CODIGOS_ARQUETIPO } from '@/lib/leads/arquetipo'
import { totales } from './campanas'
import type { MailInput } from './contenido'
import { detenerInscripciones } from './inscripciones'

export async function listarMails() {
  const filas = await db
    .select({ id: mails.id, nombre: mails.nombre, asunto: mails.asunto, contenido: mails.contenido, updatedAt: mails.updatedAt, ...totales })
    .from(mails)
    .leftJoin(mailEnvios, eq(mailEnvios.mailId, mails.id))
    .where(isNull(mails.archivadoAt))
    .groupBy(mails.id)
    .orderBy(asc(mails.nombre))
  const enCadenas = await db
    .select({ mailId: mailPasos.mailId, cadenaId: mailPasos.cadenaId, cadena: mailCadenas.nombre, dia: mailPasos.dia, orden: mailCadenas.orden })
    .from(mailPasos)
    .innerJoin(mailCadenas, eq(mailCadenas.id, mailPasos.cadenaId))
    .where(isNull(mailCadenas.archivadaAt))
  return filas.map(({ contenido, ...m }) => ({
    ...m,
    etiqueta: (contenido as { etiqueta?: string }).etiqueta ?? '',
    cadenas: enCadenas.filter((c) => c.mailId === m.id).map((c) => ({ id: c.cadenaId, nombre: c.cadena, dia: c.dia })),
  }))
}
export type MailLista = Awaited<ReturnType<typeof listarMails>>[number]

export async function guardarMail(id: string | null, d: MailInput): Promise<string> {
  if (!id) return (await db.insert(mails).values(d).returning({ id: mails.id }))[0]!.id
  const [r] = await db
    .update(mails)
    .set({ ...d, updatedAt: new Date() })
    .where(and(eq(mails.id, id), isNull(mails.archivadoAt)))
    .returning({ id: mails.id })
  if (!r) throw new NotFoundError('Mail')
  // Lo que está en la cola sale con el texto nuevo; que el registro muestre el mismo asunto
  await db.update(mailEnvios).set({ asunto: d.asunto }).where(and(eq(mailEnvios.mailId, id), eq(mailEnvios.estado, 'pendiente')))
  return r.id
}

/** No se borra: lo ya enviado sigue en el registro. */
export async function archivarMail(id: string): Promise<void> {
  const usado = await db
    .select({ nombre: mailCadenas.nombre })
    .from(mailPasos)
    .innerJoin(mailCadenas, eq(mailCadenas.id, mailPasos.cadenaId))
    .where(and(eq(mailPasos.mailId, id), isNull(mailCadenas.archivadaAt)))
  if (usado.length) throw new ConflictError(`Está en la cadena ${usado.map((u) => u.nombre).join(', ')}. Sacalo de ahí primero.`)
  const pendiente = await db.query.mailEnvios.findFirst({ where: and(eq(mailEnvios.mailId, id), eq(mailEnvios.estado, 'pendiente')) })
  if (pendiente) throw new ConflictError('Hay envíos pendientes de este mail')
  const [r] = await db.update(mails).set({ archivadoAt: new Date() }).where(eq(mails.id, id)).returning({ id: mails.id })
  if (!r) throw new NotFoundError('Mail')
}

export const cadenaSchema = z.object({
  nombre: z.string().trim().min(1, 'Poné un nombre').max(120),
  disparador: z.enum(['propuesta', 'compra']),
  arquetipos: z.array(z.enum(CODIGOS_ARQUETIPO)),
  pasos: z.array(z.object({ mailId: z.string().uuid(), dia: z.number().int().min(0).max(1095) })).max(100),
})
export type CadenaInput = z.infer<typeof cadenaSchema>

export async function listarCadenas() {
  const cadenas = await db.query.mailCadenas.findMany({ where: isNull(mailCadenas.archivadaAt), orderBy: [asc(mailCadenas.orden), asc(mailCadenas.createdAt)] })
  const pasos = await db
    .select({ cadenaId: mailPasos.cadenaId, mailId: mailPasos.mailId, dia: mailPasos.dia, nombre: mails.nombre, asunto: mails.asunto })
    .from(mailPasos)
    .innerJoin(mails, eq(mails.id, mailPasos.mailId))
    .orderBy(asc(mailPasos.dia))
  const gente = await db
    .select({ cadenaId: mailInscripciones.cadenaId, estado: mailInscripciones.estado, n: sql<number>`count(*)::int` })
    .from(mailInscripciones)
    .groupBy(mailInscripciones.cadenaId, mailInscripciones.estado)
  const porPaso = await db
    .select({ cadenaId: mailEnvios.cadenaId, mailId: mailEnvios.mailId, enviados: totales.enviados, abiertos: totales.abiertos, clics: totales.clics })
    .from(mailEnvios)
    .where(sql`${mailEnvios.cadenaId} IS NOT NULL`)
    .groupBy(mailEnvios.cadenaId, mailEnvios.mailId)
  return cadenas.map((c) => {
    const n = (e: string) => gente.find((g) => g.cadenaId === c.id && g.estado === e)?.n ?? 0
    const suyos = porPaso.filter((p) => p.cadenaId === c.id)
    const suma = (k: 'enviados' | 'abiertos' | 'clics') => suyos.reduce((a, p) => a + p[k], 0)
    return {
      id: c.id, nombre: c.nombre, disparador: c.disparador as 'propuesta' | 'compra', arquetipos: c.arquetipos, activa: c.activa,
      leads: { activa: n('activa'), pausada: n('pausada'), terminada: n('terminada'), detenida: n('detenida') },
      enviados: suma('enviados'), abiertos: suma('abiertos'), clics: suma('clics'),
      pasos: pasos.filter((p) => p.cadenaId === c.id).map((p) => {
        const t = suyos.find((x) => x.mailId === p.mailId)
        return { mailId: p.mailId, dia: p.dia, nombre: p.nombre, asunto: p.asunto, enviados: t?.enviados ?? 0, abiertos: t?.abiertos ?? 0, clics: t?.clics ?? 0 }
      }),
    }
  })
}
export type CadenaLista = Awaited<ReturnType<typeof listarCadenas>>[number]

export async function guardarCadena(id: string | null, d: CadenaInput): Promise<string> {
  if (new Set(d.pasos.map((p) => p.mailId)).size !== d.pasos.length) throw new ValidationError('Hay un mail repetido en la cadena')
  if (new Set(d.pasos.map((p) => p.dia)).size !== d.pasos.length) throw new ValidationError('Hay dos mails el mismo día')
  return db.transaction(async (tx) => {
    const vivos = d.pasos.length
      ? await tx.select({ id: mails.id }).from(mails).where(and(inArray(mails.id, d.pasos.map((p) => p.mailId)), isNull(mails.archivadoAt)))
      : []
    if (vivos.length !== d.pasos.length) throw new ValidationError('Alguno de los mails ya no existe')
    const datos = { nombre: d.nombre, disparador: d.disparador, arquetipos: d.arquetipos, updatedAt: new Date() }
    const [c] = id
      ? await tx.update(mailCadenas).set(datos).where(and(eq(mailCadenas.id, id), isNull(mailCadenas.archivadaAt))).returning({ id: mailCadenas.id })
      : await tx.insert(mailCadenas).values({ ...datos, orden: 100 }).returning({ id: mailCadenas.id })
    if (!c) throw new NotFoundError('Cadena')
    await tx.delete(mailPasos).where(eq(mailPasos.cadenaId, c.id))
    if (d.pasos.length) await tx.insert(mailPasos).values(d.pasos.map((p) => ({ ...p, cadenaId: c.id })))
    return c.id
  })
}

export async function activarCadena(id: string, activa: boolean): Promise<void> {
  if (activa) {
    const paso = await db.query.mailPasos.findFirst({ where: eq(mailPasos.cadenaId, id) })
    if (!paso) throw new ValidationError('La cadena no tiene mails')
  }
  const [r] = await db
    .update(mailCadenas)
    .set({ activa, ...(activa ? { activadaAt: new Date() } : {}), updatedAt: new Date() })
    .where(and(eq(mailCadenas.id, id), isNull(mailCadenas.archivadaAt)))
    .returning({ id: mailCadenas.id })
  if (!r) throw new NotFoundError('Cadena')
}

export async function archivarCadena(id: string): Promise<void> {
  const [r] = await db.update(mailCadenas).set({ archivadaAt: new Date(), activa: false }).where(eq(mailCadenas.id, id)).returning({ id: mailCadenas.id })
  if (!r) throw new NotFoundError('Cadena')
  await detenerInscripciones(eq(mailInscripciones.cadenaId, id), 'Se borró la cadena')
}

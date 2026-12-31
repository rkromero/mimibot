/** Campañas puntuales: un mail a un grupo de leads elegido por filtros. */
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { contacts, leads, mailCampanas, mailEnvios, mails, pipelineStages } from '@/db/schema'
import { parseFechaAR } from '@/lib/dates'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { ARQUETIPOS, CODIGOS_ARQUETIPO, arquetipoDeCampos } from '@/lib/leads/arquetipo'
import { bajasEntre } from './inscripciones'
import { DIA_MS, ESTADOS_SALIDOS, emailValido, normalizarEmail } from './reglas'

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const filtrosCampanaSchema = z.object({
  situacion: z.enum(['abiertos', 'ganados', 'perdidos', 'todos']).default('abiertos'),
  etapas: z.array(z.string().uuid()).max(50).default([]),
  arquetipos: z.array(z.enum(CODIGOS_ARQUETIPO)).default([]),
  vendedores: z.array(z.string().uuid()).max(100).default([]),
  /** Fecha en que entró el lead, inclusive */
  desde: fecha.nullable().default(null),
  hasta: fecha.nullable().default(null),
})
export type FiltrosCampana = z.infer<typeof filtrosCampanaSchema>

export type CandidatoCampana = {
  leadId: string; nombre: string; empresa: string | null; email: string; etapa: string | null; arquetipo: string | null
}
export type Excluidos = { sinMail: number; baja: number; repetidos: number; yaRecibieron: number }

export async function candidatosCampana(f: FiltrosCampana, mailId: string | null): Promise<{ candidatos: CandidatoCampana[]; excluidos: Excluidos }> {
  const filas = await db
    .select({ lead: leads, nombre: contacts.name, email: contacts.email, etapa: pipelineStages.name })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .leftJoin(pipelineStages, eq(pipelineStages.id, leads.stageId))
    .where(and(
      isNull(leads.deletedAt),
      f.situacion === 'abiertos' ? and(eq(leads.isOpen, true), isNull(leads.wonAt)) : undefined,
      f.situacion === 'ganados' ? isNotNull(leads.wonAt) : undefined,
      f.situacion === 'perdidos' ? and(eq(leads.isOpen, false), isNull(leads.wonAt)) : undefined,
      f.etapas.length ? inArray(leads.stageId, f.etapas) : undefined,
      f.vendedores.length ? inArray(leads.assignedTo, f.vendedores) : undefined,
      f.desde ? gte(leads.createdAt, parseFechaAR(f.desde)) : undefined,
      f.hasta ? lt(leads.createdAt, new Date(parseFechaAR(f.hasta).getTime() + DIA_MS)) : undefined,
    ))
    .orderBy(desc(leads.createdAt))

  const bajas = await bajasEntre([...new Set(filas.map((x) => normalizarEmail(x.email)))])
  const recibieron = new Set(mailId
    ? (await db
        .select({ email: mailEnvios.email })
        .from(mailEnvios)
        .where(and(eq(mailEnvios.mailId, mailId), inArray(mailEnvios.estado, ['pendiente', ...ESTADOS_SALIDOS])))
      ).map((x) => x.email)
    : [])
  const excluidos: Excluidos = { sinMail: 0, baja: 0, repetidos: 0, yaRecibieron: 0 }
  const vistos = new Set<string>()
  const candidatos: CandidatoCampana[] = []
  for (const x of filas) {
    const arq = arquetipoDeCampos(x.lead.customFields)?.codigo ?? 'sin_definir'
    if (f.arquetipos.length && !f.arquetipos.includes(arq)) continue
    const email = normalizarEmail(x.email)
    if (!emailValido(email)) excluidos.sinMail++
    else if (bajas.has(email)) excluidos.baja++
    else if (recibieron.has(email)) excluidos.yaRecibieron++
    else if (vistos.has(email)) excluidos.repetidos++
    else {
      vistos.add(email)
      candidatos.push({ leadId: x.lead.id, nombre: x.nombre, empresa: x.lead.empresa, email, etapa: x.etapa, arquetipo: ARQUETIPOS[arq].nombre })
    }
  }
  return { candidatos, excluidos }
}

export const crearCampanaSchema = z.object({
  nombre: z.string().trim().min(1, 'Poné un nombre').max(120),
  mailId: z.string().uuid(),
  filtros: filtrosCampanaSchema,
  leadIds: z.array(z.string().uuid()).min(1, 'Elegí al menos un lead').max(5000),
  /** null = ahora */
  programadaAt: z.string().datetime().nullable().default(null),
})

export async function crearCampana(d: z.infer<typeof crearCampanaSchema>, userId: string): Promise<{ id: string; total: number }> {
  const mail = await db.query.mails.findFirst({ where: and(eq(mails.id, d.mailId), isNull(mails.archivadoAt)) })
  if (!mail) throw new NotFoundError('Mail')
  const programadaAt = d.programadaAt ? new Date(d.programadaAt) : new Date()
  if (d.programadaAt && programadaAt.getTime() < Date.now() - 60_000) throw new ValidationError('La fecha ya pasó')
  const elegidos = new Set(d.leadIds)
  const destinos = (await candidatosCampana(d.filtros, d.mailId)).candidatos.filter((c) => elegidos.has(c.leadId))
  if (destinos.length === 0) throw new ValidationError('Ninguno de los leads elegidos puede recibir este mail')
  return db.transaction(async (tx) => {
    const [c] = await tx
      .insert(mailCampanas)
      .values({ nombre: d.nombre, mailId: d.mailId, filtros: d.filtros, programadaAt, creadoPor: userId })
      .returning({ id: mailCampanas.id })
    for (let i = 0; i < destinos.length; i += 500) {
      await tx.insert(mailEnvios).values(destinos.slice(i, i + 500).map((x) => ({
        leadId: x.leadId, mailId: d.mailId, campanaId: c!.id, email: x.email, asunto: mail.asunto, programadoAt: programadaAt, creadoPor: userId,
      })))
    }
    return { id: c!.id, total: destinos.length }
  })
}

export async function cancelarCampana(id: string): Promise<number> {
  const [c] = await db
    .update(mailCampanas)
    .set({ canceladaAt: new Date() })
    .where(and(eq(mailCampanas.id, id), isNull(mailCampanas.canceladaAt)))
    .returning({ id: mailCampanas.id })
  if (!c) throw new NotFoundError('Campaña')
  const r = await db
    .update(mailEnvios)
    .set({ estado: 'cancelado', motivo: 'Campaña cancelada' })
    .where(and(eq(mailEnvios.campanaId, id), eq(mailEnvios.estado, 'pendiente')))
    .returning({ id: mailEnvios.id })
  return r.length
}

/** Totales que se repiten en mails, cadenas y campañas. */
export const totales = {
  total: sql<number>`count(${mailEnvios.id})::int`,
  pendientes: sql<number>`(count(*) FILTER (WHERE ${mailEnvios.estado} = 'pendiente'))::int`,
  enviados: sql<number>`(count(*) FILTER (WHERE ${mailEnvios.enviadoAt} IS NOT NULL))::int`,
  entregados: sql<number>`(count(*) FILTER (WHERE ${mailEnvios.entregadoAt} IS NOT NULL))::int`,
  abiertos: sql<number>`(count(*) FILTER (WHERE ${mailEnvios.abiertoAt} IS NOT NULL))::int`,
  clics: sql<number>`(count(*) FILTER (WHERE ${mailEnvios.clicAt} IS NOT NULL))::int`,
  rebotados: sql<number>`(count(*) FILTER (WHERE ${mailEnvios.estado} IN ('rebotado','spam')))::int`,
}

export async function listarCampanas(id?: string) {
  return db
    .select({
      id: mailCampanas.id, nombre: mailCampanas.nombre, programadaAt: mailCampanas.programadaAt, canceladaAt: mailCampanas.canceladaAt,
      mailId: mailCampanas.mailId, mail: mails.nombre, asunto: mails.asunto, ...totales,
    })
    .from(mailCampanas)
    .innerJoin(mails, eq(mails.id, mailCampanas.mailId))
    .leftJoin(mailEnvios, eq(mailEnvios.campanaId, mailCampanas.id))
    .where(id ? eq(mailCampanas.id, id) : undefined)
    .groupBy(mailCampanas.id, mails.id)
    .orderBy(desc(mailCampanas.createdAt))
    .limit(200)
}

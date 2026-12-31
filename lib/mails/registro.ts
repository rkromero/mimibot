/** Consultas del registro de envíos: el general y el de cada lead. */
import { and, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { contacts, leads, mailBajas, mailCadenas, mailCampanas, mailEnvios, mailInscripciones, mailPasos, mails } from '@/db/schema'
import { ESTADOS_SALIDOS, normalizarEmail, proximoPaso } from './reglas'

export const POR_PAGINA = 50
export const ESTADOS_FILTRO = ['todos', 'pendiente', 'sin_abrir', 'abierto', 'clic', 'problema'] as const

export const filtroRegistroSchema = z.object({
  q: z.string().trim().max(100).default(''),
  estado: z.enum(ESTADOS_FILTRO).default('todos'),
  cadenaId: z.string().uuid().optional(),
  campanaId: z.string().uuid().optional(),
  mailId: z.string().uuid().optional(),
  leadId: z.string().uuid().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
})
export type FiltroRegistro = z.infer<typeof filtroRegistroSchema>

const POR_ESTADO: Record<FiltroRegistro['estado'], SQL | undefined> = {
  todos: undefined,
  pendiente: eq(mailEnvios.estado, 'pendiente'),
  sin_abrir: and(sql`${mailEnvios.estado} IN ('enviado','entregado')`, isNull(mailEnvios.abiertoAt)),
  abierto: isNotNull(mailEnvios.abiertoAt),
  clic: isNotNull(mailEnvios.clicAt),
  problema: sql`${mailEnvios.estado} IN ('rebotado','spam','fallido','omitido')`,
}

export async function listarEnvios(f: FiltroRegistro) {
  const q = f.q.replace(/[%_\\]/g, '\\$&')
  const cond = and(
    POR_ESTADO[f.estado],
    f.cadenaId ? eq(mailEnvios.cadenaId, f.cadenaId) : undefined,
    f.campanaId ? eq(mailEnvios.campanaId, f.campanaId) : undefined,
    f.mailId ? eq(mailEnvios.mailId, f.mailId) : undefined,
    f.leadId ? eq(mailEnvios.leadId, f.leadId) : undefined,
    q ? or(ilike(contacts.name, `%${q}%`), ilike(leads.empresa, `%${q}%`), ilike(mailEnvios.email, `%${q}%`), ilike(mailEnvios.asunto, `%${q}%`)) : undefined,
  )
  const filas = await db
    .select({
      id: mailEnvios.id, leadId: mailEnvios.leadId, nombre: contacts.name, empresa: leads.empresa, email: mailEnvios.email,
      asunto: mailEnvios.asunto, mail: mails.nombre, cadena: mailCadenas.nombre, campana: mailCampanas.nombre, dia: mailEnvios.dia,
      estado: mailEnvios.estado, motivo: mailEnvios.motivo, programadoAt: mailEnvios.programadoAt, enviadoAt: mailEnvios.enviadoAt,
      entregadoAt: mailEnvios.entregadoAt, abiertoAt: mailEnvios.abiertoAt, aperturas: mailEnvios.aperturas,
      clicAt: mailEnvios.clicAt, clics: mailEnvios.clics,
      total: sql<number>`(count(*) OVER ())::int`,
    })
    .from(mailEnvios)
    .innerJoin(mails, eq(mails.id, mailEnvios.mailId))
    .innerJoin(leads, eq(leads.id, mailEnvios.leadId))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .leftJoin(mailCadenas, eq(mailCadenas.id, mailEnvios.cadenaId))
    .leftJoin(mailCampanas, eq(mailCampanas.id, mailEnvios.campanaId))
    .where(cond)
    .orderBy(desc(sql`coalesce(${mailEnvios.enviadoAt}, ${mailEnvios.programadoAt})`), desc(mailEnvios.createdAt))
    .limit(POR_PAGINA)
    .offset((f.pagina - 1) * POR_PAGINA)
  return { envios: filas.map(({ total: _t, ...r }) => r), total: filas[0]?.total ?? 0, porPagina: POR_PAGINA }
}
export type EnvioRegistro = Awaited<ReturnType<typeof listarEnvios>>['envios'][number]

/** Todo lo de mails de un lead: su cadena, el próximo y lo que ya se le mandó. */
export async function mailsDelLead(leadId: string) {
  const [contacto] = await db
    .select({ email: contacts.email })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(eq(leads.id, leadId))
  const email = normalizarEmail(contacto?.email)
  const baja = email ? await db.query.mailBajas.findFirst({ where: eq(mailBajas.email, email) }) : undefined
  const [ins] = await db
    .select({ i: mailInscripciones, cadena: mailCadenas.nombre })
    .from(mailInscripciones)
    .innerJoin(mailCadenas, eq(mailCadenas.id, mailInscripciones.cadenaId))
    .where(eq(mailInscripciones.leadId, leadId))
    .orderBy(sql`${mailInscripciones.estado} IN ('activa','pausada') DESC`, desc(mailInscripciones.updatedAt))
    .limit(1)
  const { envios, total } = await listarEnvios(filtroRegistroSchema.parse({ leadId }))

  let cadena = null
  if (ins) {
    const pasos = await db
      .select({ mailId: mailPasos.mailId, dia: mailPasos.dia, nombre: mails.nombre })
      .from(mailPasos)
      .innerJoin(mails, eq(mails.id, mailPasos.mailId))
      .where(eq(mailPasos.cadenaId, ins.i.cadenaId))
    const suyos = await db
      .select({ mailId: mailEnvios.mailId, estado: mailEnvios.estado })
      .from(mailEnvios)
      .where(eq(mailEnvios.inscripcionId, ins.i.id))
    const vigente = ins.i.estado === 'activa' || ins.i.estado === 'pausada'
    const recibidos = await db
      .select({ mailId: mailEnvios.mailId })
      .from(mailEnvios)
      .where(and(inArray(mailEnvios.estado, [...ESTADOS_SALIDOS]), or(eq(mailEnvios.leadId, leadId), eq(mailEnvios.email, email))))
    const listos = new Set([...suyos.filter((s) => s.estado !== 'pendiente'), ...recibidos].map((s) => s.mailId))
    const sig = vigente ? proximoPaso(pasos, ins.i, listos) : null
    cadena = {
      nombre: ins.cadena, estado: ins.i.estado, motivo: ins.i.motivo,
      enviados: suyos.filter((s) => (ESTADOS_SALIDOS as readonly string[]).includes(s.estado)).length, pasos: pasos.length,
      proximo: sig ? { nombre: pasos.find((p) => p.mailId === sig.mailId)!.nombre, desde: sig.desde } : null,
    }
  }
  return { email: email || null, baja: baja?.motivo ?? null, cadena, envios, total }
}
export type MailsDelLead = Awaited<ReturnType<typeof mailsDelLead>>

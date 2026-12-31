/**
 * Quién está en qué cadena. Un lead recibe una sola cadena a la vez: entra
 * solo con el disparador (salió la propuesta, se ganó) según su arquetipo, y
 * sale si compra, si se pierde, si cambia de arquetipo o si se da de baja.
 */
import { and, desc, eq, gte, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, contacts, leads, mailBajas, mailCadenas, mailEnvios, mailInscripciones } from '@/db/schema'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import { arquetipoDeCampos } from '@/lib/leads/arquetipo'
import { DIA_MS, emailValido, normalizarEmail } from './reglas'

export type Cadena = typeof mailCadenas.$inferSelect
type Lead = Pick<typeof leads.$inferSelect, 'isOpen' | 'wonAt' | 'deletedAt' | 'customFields'>

const CAMBIO_ARQUETIPO = 'Cambió el arquetipo'
/** El arquetipo se identifica unos segundos después de salir la propuesta */
const ESPERA_ARQUETIPO_MS = 10 * 60_000

/** Por qué el lead tiene que salir de la cadena, o null si sigue. */
export function motivoSalida(
  cadena: Pick<Cadena, 'disparador' | 'arquetipos'>,
  lead: Lead,
  o: { email: string; baja: boolean; manual: boolean },
): string | null {
  if (lead.deletedAt) return 'Lead borrado'
  if (o.baja) return 'No recibe más mails'
  if (!emailValido(o.email)) return 'Sin mail válido'
  if (cadena.disparador === 'compra') return null
  if (lead.wonAt) return 'Compró'
  if (!lead.isOpen) return 'Lead cerrado'
  const arq = arquetipoDeCampos(lead.customFields)?.codigo
  if (!o.manual && arq && cadena.arquetipos.length > 0 && !cadena.arquetipos.includes(arq)) return CAMBIO_ARQUETIPO
  return null
}

/** Direcciones (en minúsculas) que ya no reciben mails, entre las dadas. */
export async function bajasEntre(emails: string[]): Promise<Set<string>> {
  if (emails.length === 0) return new Set()
  const r = await db.select({ email: mailBajas.email }).from(mailBajas).where(inArray(mailBajas.email, emails))
  return new Set(r.map((x) => x.email))
}

/** Saca a un lead de una cadena y cancela lo que estaba por salir. */
export async function detenerInscripciones(cond: SQL, motivo: string): Promise<number> {
  const filas = await db
    .update(mailInscripciones)
    .set({ estado: 'detenida', motivo, updatedAt: new Date() })
    .where(and(cond, inArray(mailInscripciones.estado, ['activa', 'pausada'])))
    .returning({ id: mailInscripciones.id })
  if (filas.length > 0) {
    await db
      .update(mailEnvios)
      .set({ estado: 'cancelado', motivo })
      .where(and(inArray(mailEnvios.inscripcionId, filas.map((f) => f.id)), eq(mailEnvios.estado, 'pendiente')))
  }
  return filas.length
}

/** Revisa las inscripciones vigentes y saca las que ya no corresponden. */
export async function sacarLosQueNoCorresponden(): Promise<void> {
  const filas = await db
    .select({ i: mailInscripciones, c: mailCadenas, l: leads, email: contacts.email })
    .from(mailInscripciones)
    .innerJoin(mailCadenas, eq(mailCadenas.id, mailInscripciones.cadenaId))
    .innerJoin(leads, eq(leads.id, mailInscripciones.leadId))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(inArray(mailInscripciones.estado, ['activa', 'pausada']))
  const bajas = await bajasEntre(filas.map((f) => normalizarEmail(f.email)))
  for (const f of filas) {
    const email = normalizarEmail(f.email)
    const motivo = motivoSalida(f.c, f.l, { email, baja: bajas.has(email), manual: f.i.manual })
    if (motivo) await detenerInscripciones(eq(mailInscripciones.id, f.i.id), motivo)
  }
}

export type CandidatoCadena = { leadId: string; nombre: string; empresa: string | null; email: string }

/**
 * Leads que cumplen el disparador y el arquetipo y nunca estuvieron en una
 * cadena de ese disparador. `desde` null = también los de antes de activarla.
 */
export async function candidatosCadena(cadena: Cadena, desde: Date | null, ahora = new Date()): Promise<CandidatoCadena[]> {
  const compra = cadena.disparador === 'compra'
  const propuesta = db
    .select({ leadId: activityLog.leadId, primera: sql<string>`min(${activityLog.createdAt})`.as('primera') })
    .from(activityLog)
    .where(eq(activityLog.action, 'propuesta_enviada'))
    .groupBy(activityLog.leadId)
    .as('propuesta')

  const filas = await db
    .select({ lead: leads, nombre: contacts.name, email: contacts.email, primera: propuesta.primera })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .leftJoin(propuesta, eq(propuesta.leadId, leads.id))
    .where(and(
      isNull(leads.deletedAt),
      isNotNull(contacts.email),
      compra
        ? and(isNotNull(leads.wonAt), desde ? gte(leads.wonAt, desde) : undefined)
        : and(eq(leads.isOpen, true), isNull(leads.wonAt), isNotNull(propuesta.primera)),
      sql`NOT EXISTS (
        SELECT 1 FROM mail_inscripciones i JOIN mail_cadenas c ON c.id = i.cadena_id
        WHERE i.lead_id = ${leads.id} AND (
          i.cadena_id = ${cadena.id} OR i.estado IN ('activa','pausada')
          OR (c.disparador = ${cadena.disparador} AND i.motivo IS DISTINCT FROM ${CAMBIO_ARQUETIPO})
        ))`,
    ))
    .orderBy(desc(leads.createdAt))

  const vistos = await emailsEnCadena()
  const bajas = await bajasEntre(filas.map((f) => normalizarEmail(f.email)))
  const salida: CandidatoCadena[] = []
  for (const f of filas) {
    const email = normalizarEmail(f.email)
    if (!emailValido(email) || vistos.has(email) || bajas.has(email)) continue
    if (!compra) {
      // activity_log guarda la hora en UTC sin zona
      const primera = new Date(`${f.primera!.replace(' ', 'T')}Z`)
      if (desde && primera < desde) continue
      const arq = arquetipoDeCampos(f.lead.customFields)?.codigo
      if (!arq && ahora.getTime() - primera.getTime() < ESPERA_ARQUETIPO_MS) continue
      if (cadena.arquetipos.length > 0 && !cadena.arquetipos.includes(arq ?? 'sin_definir')) continue
    }
    vistos.add(email)
    salida.push({ leadId: f.lead.id, nombre: f.nombre, empresa: f.lead.empresa, email })
  }
  return salida
}

/** Dos leads con el mismo mail no reciben dos cadenas a la vez. */
async function emailsEnCadena(): Promise<Set<string>> {
  const r = await db
    .select({ email: contacts.email })
    .from(mailInscripciones)
    .innerJoin(leads, eq(leads.id, mailInscripciones.leadId))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(inArray(mailInscripciones.estado, ['activa', 'pausada']))
  return new Set(r.map((x) => normalizarEmail(x.email)))
}

async function insertar(cadenaId: string, leadIds: string[], desdeDia = 0): Promise<number> {
  if (leadIds.length === 0) return 0
  const r = await db
    .insert(mailInscripciones)
    .values(leadIds.map((leadId) => ({
      cadenaId, leadId,
      // Entrar por un mail más adelante es como haber arrancado esos días antes
      ...(desdeDia > 0 ? { ultimoDia: desdeDia, inicioAt: new Date(Date.now() - desdeDia * DIA_MS) } : {}),
    })))
    .onConflictDoNothing()
    .returning({ id: mailInscripciones.id })
  return r.length
}

/** Suma a las cadenas activas los leads que dispararon después de activarlas. */
export async function inscribirNuevos(): Promise<number> {
  const cadenas = await db.query.mailCadenas.findMany({
    where: and(eq(mailCadenas.activa, true), isNull(mailCadenas.archivadaAt)),
    orderBy: (c, { asc }) => [asc(c.orden)],
  })
  let n = 0
  for (const c of cadenas) {
    n += await insertar(c.id, (await candidatosCadena(c, c.activadaAt ?? new Date())).map((x) => x.leadId))
  }
  return n
}

/** Suma a los leads que ya tenían propuesta antes de activar la cadena. */
export async function inscribirActuales(cadenaId: string, desdeDia = 0): Promise<number> {
  const cadena = await db.query.mailCadenas.findFirst({ where: and(eq(mailCadenas.id, cadenaId), isNull(mailCadenas.archivadaAt)) })
  if (!cadena) throw new NotFoundError('Cadena')
  if (!cadena.activa) throw new ValidationError('Primero activá la cadena')
  return insertar(cadena.id, (await candidatosCadena(cadena, null)).map((x) => x.leadId), desdeDia)
}

/** Pone a un lead en una cadena a mano, sacándolo de la que tuviera. */
export async function inscribirAMano(leadId: string, cadenaId: string): Promise<void> {
  const cadena = await db.query.mailCadenas.findFirst({ where: and(eq(mailCadenas.id, cadenaId), isNull(mailCadenas.archivadaAt)) })
  if (!cadena) throw new NotFoundError('Cadena')
  const [f] = await db
    .select({ l: leads, email: contacts.email })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(eq(leads.id, leadId))
  if (!f) throw new NotFoundError('Lead')
  const email = normalizarEmail(f.email)
  const motivo = motivoSalida(cadena, f.l, { email, baja: (await bajasEntre([email])).has(email), manual: true })
  if (motivo) throw new ValidationError(`No se puede sumar a la cadena: ${motivo.toLowerCase()}`)
  const previa = await db.query.mailInscripciones.findFirst({
    where: and(eq(mailInscripciones.leadId, leadId), eq(mailInscripciones.cadenaId, cadenaId)),
  })
  if (previa && (previa.estado === 'activa' || previa.estado === 'terminada')) {
    throw new ConflictError(previa.estado === 'activa' ? 'Ya está en esa cadena' : 'Ya recibió toda esa cadena')
  }
  await detenerInscripciones(and(eq(mailInscripciones.leadId, leadId), sql`${mailInscripciones.cadenaId} <> ${cadenaId}`)!, 'Pasó a otra cadena')
  if (previa) {
    // Retoma desde donde había quedado
    await db
      .update(mailInscripciones)
      .set({ estado: 'activa', motivo: null, manual: true, updatedAt: new Date() })
      .where(eq(mailInscripciones.id, previa.id))
    // Lo que se canceló al salir vuelve a poder mandarse
    await db.delete(mailEnvios).where(and(eq(mailEnvios.inscripcionId, previa.id), eq(mailEnvios.estado, 'cancelado')))
  } else {
    await db.insert(mailInscripciones).values({ leadId, cadenaId, manual: true })
  }
}

export async function pausarOReanudar(leadId: string, accion: 'pausar' | 'reanudar' | 'sacar'): Promise<void> {
  if (accion === 'sacar') {
    await detenerInscripciones(eq(mailInscripciones.leadId, leadId), 'Lo sacaron a mano')
    return
  }
  await db
    .update(mailInscripciones)
    .set({ estado: accion === 'pausar' ? 'pausada' : 'activa', updatedAt: new Date() })
    .where(and(eq(mailInscripciones.leadId, leadId), eq(mailInscripciones.estado, accion === 'pausar' ? 'activa' : 'pausada')))
}

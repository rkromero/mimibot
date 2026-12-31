/**
 * Quién está en qué cadena. Un lead recibe una sola cadena a la vez: entra
 * solo con el disparador (salió la propuesta, se ganó) según su arquetipo, y
 * sale si compra, si cambia de arquetipo, si se da de baja o si se pierde por
 * un motivo que no sigue con mails (MOTIVOS_SIGUEN_MAILS). Al cambiar de
 * arquetipo pasa a la cadena del nuevo; si vuelve, retoma la anterior.
 */
import { and, desc, eq, gte, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, contacts, leads, mailBajas, mailCadenas, mailEnvios, mailInscripciones, mailPasos } from '@/db/schema'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import { arquetipoDeCampos } from '@/lib/leads/arquetipo'
import { MOTIVOS_SIGUEN_MAILS, perdidoSigueConMails } from '@/lib/leads/motivos-perdida'
import {
  avanceAlCambiar, CAMBIO_ARQUETIPO, DIA_MS, emailValido, ESTADOS_SALIDOS, LEAD_CERRADO, modoEntrada, normalizarEmail, type Avance, type InscripcionPrevia,
} from './reglas'

export type Cadena = typeof mailCadenas.$inferSelect
type Lead = Pick<typeof leads.$inferSelect, 'isOpen' | 'wonAt' | 'deletedAt' | 'motivoPerdida' | 'customFields'>

/** El arquetipo se identifica unos segundos después de salir la propuesta */
const ESPERA_ARQUETIPO_MS = 10 * 60_000

/** Por qué el lead tiene que salir de la cadena, o null si sigue. */
export function motivoSalida(
  cadena: Pick<Cadena, 'disparador' | 'arquetipos'>,
  lead: Lead,
  o: { email: string; baja: boolean; manual: boolean; comproDespues?: boolean },
): string | null {
  if (lead.deletedAt) return 'Lead borrado'
  if (o.baja) return 'No recibe más mails'
  if (!emailValido(o.email)) return 'Sin mail válido'
  if (cadena.disparador === 'compra') return null
  if (lead.wonAt || o.comproDespues) return 'Compró'
  if (!lead.isOpen && !perdidoSigueConMails(lead.motivoPerdida)) return LEAD_CERRADO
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

/** Última compra de cada dirección: si un lead perdido vuelve a escribir, se crea otro lead con el mismo contacto. */
async function comprasPorEmail(emails: string[]): Promise<Map<string, Date>> {
  if (emails.length === 0) return new Map()
  const r = await db
    .select({ email: contacts.email, wonAt: leads.wonAt })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(and(isNotNull(leads.wonAt), isNull(leads.deletedAt), inArray(sql`lower(trim(${contacts.email}))`, emails)))
    .orderBy(leads.wonAt)
  return new Map(r.map((x) => [normalizarEmail(x.email), x.wonAt!]))
}

/** ¿Esa dirección compró por otro lead después de que este se perdiera? */
const comproDespues = (lead: Pick<typeof leads.$inferSelect, 'isOpen' | 'perdidoAt'>, compra: Date | undefined): boolean =>
  !lead.isOpen && !!compra && (!lead.perdidoAt || compra >= lead.perdidoAt)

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
  const emails = filas.map((f) => normalizarEmail(f.email))
  const [bajas, compras] = [await bajasEntre(emails), await comprasPorEmail(emails)]
  for (const f of filas) {
    const email = normalizarEmail(f.email)
    const motivo = motivoSalida(f.c, f.l, { email, baja: bajas.has(email), manual: f.i.manual, comproDespues: comproDespues(f.l, compras.get(email)) })
    if (motivo) await detenerInscripciones(eq(mailInscripciones.id, f.i.id), motivo)
  }
}

export type CandidatoCadena = {
  leadId: string; nombre: string; empresa: string | null; email: string
  modo: 'nueva' | 'cambio' | 'retomar'; propuestaAt: Date | null
}

/**
 * Leads que cumplen el disparador y el arquetipo y pueden entrar (modoEntrada).
 * `desde` null = también los de antes de activarla. A quien le cambiaron el
 * arquetipo no se le mira la fecha: ya venía recibiendo mails. Los perdidos por
 * un motivo que sigue con mails también entran, salvo al sumar a los de antes.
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
        : and(
            or(eq(leads.isOpen, true), inArray(leads.motivoPerdida, [...MOTIVOS_SIGUEN_MAILS])),
            isNull(leads.wonAt), isNotNull(propuesta.primera),
          ),
    ))
    .orderBy(desc(leads.createdAt))

  const vistos = await emailsEnCadena()
  const previas = await inscripcionesPrevias(filas.map((f) => f.lead.id))
  const emails = filas.map((f) => normalizarEmail(f.email))
  const [bajas, compras] = [await bajasEntre(emails), await comprasPorEmail(emails)]
  const salida: CandidatoCadena[] = []
  for (const f of filas) {
    const email = normalizarEmail(f.email)
    if (!emailValido(email) || vistos.has(email) || bajas.has(email)) continue
    if (!compra && !f.lead.isOpen && (!desde || comproDespues(f.lead, compras.get(email)))) continue
    const arq = arquetipoDeCampos(f.lead.customFields)?.codigo
    const modo = modoEntrada(cadena, previas.get(f.lead.id) ?? [], arq ?? 'sin_definir')
    if (!modo) continue
    const primera = f.primera ? deActividad(f.primera) : null
    if (!compra && primera) {
      if (desde && modo === 'nueva' && primera < desde) continue
      if (!arq && ahora.getTime() - primera.getTime() < ESPERA_ARQUETIPO_MS) continue
      if (cadena.arquetipos.length > 0 && !cadena.arquetipos.includes(arq ?? 'sin_definir')) continue
    }
    vistos.add(email)
    salida.push({ leadId: f.lead.id, nombre: f.nombre, empresa: f.lead.empresa, email, modo, propuestaAt: primera })
  }
  return salida
}

/** activity_log guarda la hora en UTC sin zona */
const deActividad = (t: string) => new Date(`${t.replace(' ', 'T')}Z`)

async function inscripcionesPrevias(leadIds: string[]): Promise<Map<string, InscripcionPrevia[]>> {
  const r = new Map<string, InscripcionPrevia[]>()
  if (leadIds.length === 0) return r
  const filas = await db
    .select({ leadId: mailInscripciones.leadId, estado: mailInscripciones.estado, motivo: mailInscripciones.motivo, cadena: mailCadenas })
    .from(mailInscripciones)
    .innerJoin(mailCadenas, eq(mailCadenas.id, mailInscripciones.cadenaId))
    .where(inArray(mailInscripciones.leadId, leadIds))
  for (const { leadId, ...p } of filas) r.set(leadId, [...(r.get(leadId) ?? []), p])
  return r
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
    const entran = await candidatosCadena(c, c.activadaAt ?? new Date())
    n += await insertar(c.id, entran.filter((x) => x.modo === 'nueva').map((x) => x.leadId))
    for (const x of entran) {
      if (x.modo === 'nueva') continue
      await cambiarDeCadena(x.leadId, c.id, x.propuestaAt, false)
      n++
    }
  }
  return n
}

/** Pasa al lead a esta cadena, o lo devuelve a donde había quedado si ya estuvo. */
async function cambiarDeCadena(leadId: string, cadenaId: string, propuestaAt: Date | null, manual: boolean): Promise<void> {
  const ahora = new Date()
  const previa = await db.query.mailInscripciones.findFirst({
    where: and(eq(mailInscripciones.leadId, leadId), eq(mailInscripciones.cadenaId, cadenaId)),
  })
  const pasos = await db.select({ mailId: mailPasos.mailId, dia: mailPasos.dia }).from(mailPasos).where(eq(mailPasos.cadenaId, cadenaId))
  const ultimo = await db.query.mailEnvios.findFirst({
    where: and(eq(mailEnvios.leadId, leadId), inArray(mailEnvios.estado, [...ESTADOS_SALIDOS]), isNotNull(mailEnvios.enviadoAt)),
    orderBy: [desc(mailEnvios.enviadoAt)],
    columns: { enviadoAt: true },
  })
  const { inicioAt, ultimoDia, ultimoEnvioAt }: Avance = avanceAlCambiar(pasos, previa ?? null, { propuestaAt, ultimoMailAt: ultimo?.enviadoAt ?? null, ahora })
  const avance = { inicioAt, ultimoDia, ultimoEnvioAt }
  if (!previa) {
    await db.insert(mailInscripciones).values({ leadId, cadenaId, manual, ...avance }).onConflictDoNothing()
    return
  }
  await db
    .update(mailInscripciones)
    .set({ estado: 'activa', motivo: null, manual, ...avance, updatedAt: ahora })
    .where(eq(mailInscripciones.id, previa.id))
  // Lo que se canceló al salir vuelve a poder mandarse
  await db.delete(mailEnvios).where(and(eq(mailEnvios.inscripcionId, previa.id), eq(mailEnvios.estado, 'cancelado')))
}

/** Los que se pueden sumar a mano; quien vuelve a su cadena la retoma solo. */
export const candidatosActuales = async (cadena: Cadena) => (await candidatosCadena(cadena, null)).filter((x) => x.modo !== 'retomar')

/** Suma a los leads que ya tenían propuesta antes de activar la cadena. */
export async function inscribirActuales(cadenaId: string, desdeDia = 0): Promise<number> {
  const cadena = await db.query.mailCadenas.findFirst({ where: and(eq(mailCadenas.id, cadenaId), isNull(mailCadenas.archivadaAt)) })
  if (!cadena) throw new NotFoundError('Cadena')
  if (!cadena.activa) throw new ValidationError('Primero activá la cadena')
  return insertar(cadena.id, (await candidatosActuales(cadena)).map((x) => x.leadId), desdeDia)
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
  const otra = await db.query.mailInscripciones.findFirst({ where: eq(mailInscripciones.leadId, leadId), columns: { id: true } })
  const [p] = await db
    .select({ primera: sql<string | null>`min(${activityLog.createdAt})` })
    .from(activityLog)
    .where(and(eq(activityLog.leadId, leadId), eq(activityLog.action, 'propuesta_enviada')))
  // Sin cadena anterior arranca por la bienvenida; la de compra, siempre
  const propuestaAt = otra && cadena.disparador === 'propuesta' && p?.primera ? deActividad(p.primera) : null
  await cambiarDeCadena(leadId, cadenaId, propuestaAt, true)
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

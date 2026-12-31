/**
 * Motor de mails. El programador lo llama cada minuto:
 *   1. saca de las cadenas a quien ya no corresponde y suma a los nuevos,
 *   2. pone en la cola el próximo mail de cada cadena si ya le toca,
 *   3. manda lo pendiente (primero cadenas y envíos a mano, después campañas)
 *      hasta el tope diario y dentro del horario.
 * Con el interruptor general apagado no hace nada.
 */
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { Resend } from 'resend'
import { db } from '@/db'
import { contacts, leads, mailCadenas, mailCampanas, mailConfig, mailEnvios, mailInscripciones, mailPasos, mails } from '@/db/schema'
import { fechaISO_AR, parseFechaAR } from '@/lib/dates'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { armarEnvio, conPixel, urlBaja } from './armar-envio'
import { faltaParaEnviar, leerConfig, urlPublica, type ConfigMails } from './config'
import { bajasEntre, inscribirNuevos, sacarLosQueNoCorresponden } from './inscripciones'
import { ESTADOS_SALIDOS, emailValido, enVentana, normalizarEmail, proximoPaso } from './reglas'

/** Resend admite pocos pedidos por segundo */
const PAUSA_MS = 600
const MAX_POR_VUELTA = 40
const MAX_INTENTOS = 3

declare global {
  // eslint-disable-next-line no-var
  var __mailsEnCurso: boolean | undefined
}

type Envio = typeof mailEnvios.$inferSelect
type Resultado = 'enviado' | 'descartado' | 'cortar'

export async function procesarMails(ahora = new Date()): Promise<{ enviados: number }> {
  if (globalThis.__mailsEnCurso) return { enviados: 0 }
  globalThis.__mailsEnCurso = true
  try {
    const cfg = await leerConfig()
    if (!cfg.activo) return { enviados: 0 }
    await sacarLosQueNoCorresponden()
    await inscribirNuevos()
    if (faltaParaEnviar(cfg).length > 0 || !enVentana(ahora, cfg)) return { enviados: 0 }
    await encolarPasos(ahora)

    const cupo = Math.min(MAX_POR_VUELTA, cfg.topeDiario - (await enviadosHoy(ahora)))
    if (cupo <= 0) return { enviados: 0 }
    const cola = await db
      .select({ e: mailEnvios })
      .from(mailEnvios)
      .leftJoin(mailInscripciones, eq(mailInscripciones.id, mailEnvios.inscripcionId))
      .leftJoin(mailCadenas, eq(mailCadenas.id, mailEnvios.cadenaId))
      .where(and(
        eq(mailEnvios.estado, 'pendiente'),
        lte(mailEnvios.programadoAt, ahora),
        // Los de una cadena o un lead en pausa esperan
        sql`(${mailEnvios.inscripcionId} IS NULL OR (${mailInscripciones.estado} = 'activa' AND ${mailCadenas.activa}))`,
      ))
      .orderBy(sql`${mailEnvios.campanaId} IS NOT NULL`, asc(mailEnvios.programadoAt), asc(mailEnvios.createdAt))
      .limit(cupo)

    let enviados = 0
    for (const { e } of cola) {
      const r = await mandar(e, cfg)
      if (r === 'cortar') break
      if (r === 'enviado') {
        enviados++
        await new Promise((ok) => setTimeout(ok, PAUSA_MS))
      }
    }
    return { enviados }
  } finally {
    globalThis.__mailsEnCurso = false
  }
}

export async function enviadosHoy(ahora = new Date()): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(mailEnvios)
    .where(gte(mailEnvios.enviadoAt, parseFechaAR(fechaISO_AR(ahora))))
  return r?.n ?? 0
}

/** Pone en la cola el próximo mail de cada lead al que ya le toca. */
async function encolarPasos(ahora: Date): Promise<void> {
  const activas = await db
    .select({ i: mailInscripciones, email: contacts.email })
    .from(mailInscripciones)
    .innerJoin(mailCadenas, eq(mailCadenas.id, mailInscripciones.cadenaId))
    .innerJoin(leads, eq(leads.id, mailInscripciones.leadId))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(and(eq(mailInscripciones.estado, 'activa'), eq(mailCadenas.activa, true)))
  if (activas.length === 0) return

  const pasos = await db
    .select({ cadenaId: mailPasos.cadenaId, mailId: mailPasos.mailId, dia: mailPasos.dia, asunto: mails.asunto })
    .from(mailPasos)
    .innerJoin(mails, eq(mails.id, mailPasos.mailId))
  const previos = await db
    .select({ inscripcionId: mailEnvios.inscripcionId, mailId: mailEnvios.mailId, estado: mailEnvios.estado })
    .from(mailEnvios)
    .where(inArray(mailEnvios.inscripcionId, activas.map((a) => a.i.id)))

  const recibidos = await db
    .select({ email: mailEnvios.email, leadId: mailEnvios.leadId, mailId: mailEnvios.mailId })
    .from(mailEnvios)
    .where(and(
      inArray(mailEnvios.estado, [...ESTADOS_SALIDOS]),
      or(inArray(mailEnvios.leadId, activas.map((a) => a.i.leadId)), inArray(mailEnvios.email, activas.map((a) => normalizarEmail(a.email)))),
    ))

  for (const { i, email } of activas) {
    const suyos = previos.filter((p) => p.inscripcionId === i.id)
    if (suyos.some((p) => p.estado === 'pendiente')) continue
    const sig = proximoPaso(pasos.filter((p) => p.cadenaId === i.cadenaId), i, new Set([
      ...suyos.map((p) => p.mailId),
      // Ya le llegó por otro lado: a mano, en una campaña o por otra cadena
      ...recibidos.filter((r) => r.leadId === i.leadId || r.email === normalizarEmail(email)).map((r) => r.mailId),
    ]))
    if (!sig) {
      await db.update(mailInscripciones).set({ estado: 'terminada', updatedAt: ahora }).where(eq(mailInscripciones.id, i.id))
      continue
    }
    if (sig.desde > ahora) continue
    await db
      .insert(mailEnvios)
      .values({
        leadId: i.leadId, mailId: sig.mailId, inscripcionId: i.id, cadenaId: i.cadenaId, dia: sig.dia,
        email: normalizarEmail(email), asunto: pasos.find((p) => p.mailId === sig.mailId)!.asunto, programadoAt: sig.desde,
      })
      .onConflictDoNothing()
  }
}

const cerrar = (id: string, estado: string, motivo: string) =>
  db.update(mailEnvios).set({ estado, motivo: motivo.slice(0, 300) }).where(eq(mailEnvios.id, id))

/** Avanza la cadena aunque el mail no haya salido, para no trabarla en ese paso. */
async function avanzarCadena(e: Envio, cuando: Date): Promise<void> {
  if (!e.inscripcionId) return
  await db
    .update(mailInscripciones)
    .set({ ultimoDia: e.dia, ultimoEnvioAt: cuando, updatedAt: cuando })
    .where(eq(mailInscripciones.id, e.inscripcionId))
}

async function mandar(e: Envio, cfg: ConfigMails): Promise<Resultado> {
  const [f] = await db
    .select({ mail: mails, lead: leads, nombre: contacts.name, email: contacts.email, cancelada: mailCampanas.canceladaAt })
    .from(mailEnvios)
    .innerJoin(mails, eq(mails.id, mailEnvios.mailId))
    .innerJoin(leads, eq(leads.id, mailEnvios.leadId))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .leftJoin(mailCampanas, eq(mailCampanas.id, mailEnvios.campanaId))
    // Se vuelve a leer: pudo cancelarse mientras salían los anteriores
    .where(and(eq(mailEnvios.id, e.id), eq(mailEnvios.estado, 'pendiente')))
  if (!f) return 'descartado'

  const email = normalizarEmail(f.email)
  const motivo = f.cancelada ? 'Campaña cancelada'
    : f.lead.deletedAt ? 'Lead borrado'
    : !emailValido(email) ? 'Sin mail válido'
    : (await bajasEntre([email])).has(email) ? 'No recibe más mails'
    : (await yaLoRecibio(e.mailId, e.leadId, email)) ? 'Ya había recibido este mail'
    : null
  if (motivo) {
    await cerrar(e.id, 'omitido', motivo)
    return 'descartado'
  }

  const base = urlPublica()
  let error: { name: string; message: string } | null
  let resendId: string | null = null
  let armado: ReturnType<typeof armarEnvio>
  try {
    armado = armarEnvio(f.mail, { nombre: f.nombre, empresa: f.lead.empresa }, e.id, base)
  } catch (err) {
    console.error('[mails] contenido inválido', { mailId: f.mail.id, err })
    await cerrar(e.id, 'fallido', 'El código del mail está mal cargado')
    await avanzarCadena(e, new Date())
    return 'descartado'
  }
  try {
    const r = await new Resend(process.env['RESEND_API_KEY']).emails.send({
      from: `${cfg.remitenteNombre.replace(/[<>"\r\n]/g, '')} <${cfg.remitenteEmail}>`,
      to: email,
      ...(emailValido(cfg.responderA) ? { replyTo: cfg.responderA } : {}),
      subject: armado.asunto,
      html: conPixel(armado.html, e.id, base),
      text: armado.texto,
      headers: {
        'List-Unsubscribe': `<${urlBaja(base, e.id)}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      tags: [{ name: 'envio', value: e.id }],
    }, { idempotencyKey: e.id })
    error = r.error
    resendId = r.data?.id ?? null
  } catch (err) {
    error = { name: 'conexion', message: err instanceof Error ? err.message : String(err) }
  }

  if (error) return registrarError(e, error)

  const ahora = new Date()
  await db
    .update(mailEnvios)
    // El aviso de entrega pudo llegar antes que esta línea: no se pisa el estado
    .set({
      estado: sql`CASE WHEN ${mailEnvios.estado} = 'pendiente' THEN 'enviado' ELSE ${mailEnvios.estado} END`,
      motivo: null, resendId, enviadoAt: ahora, email, asunto: armado.asunto, html: armado.html, enlaces: armado.enlaces,
    })
    .where(eq(mailEnvios.id, e.id))
  await avanzarCadena(e, ahora)
  if (cfg.ultimoError) {
    await db.update(mailConfig).set({ ultimoError: null }).where(eq(mailConfig.id, 1))
    cfg.ultimoError = null
  }
  return 'enviado'
}

/** El mismo mail, por el camino que sea, a ese lead o a esa dirección. */
async function yaLoRecibio(mailId: string, leadId: string, email: string, estados: string[] = [...ESTADOS_SALIDOS]): Promise<boolean> {
  const r = await db.query.mailEnvios.findFirst({
    where: and(eq(mailEnvios.mailId, mailId), inArray(mailEnvios.estado, estados), or(eq(mailEnvios.leadId, leadId), eq(mailEnvios.email, email))),
    columns: { id: true },
  })
  return !!r
}

/** Errores de la cuenta: no son culpa de este mail, así que queda esperando. */
const DE_CUENTA = [
  'rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded', 'missing_api_key', 'invalid_api_key', 'invalid_api_Key',
  'restricted_api_key', 'invalid_from_address', 'invalid_access', 'application_error', 'internal_server_error', 'conexion',
]

async function registrarError(e: Envio, error: { name: string; message: string }): Promise<Resultado> {
  const deCuenta = DE_CUENTA.includes(error.name) || /domain|api key/i.test(error.message)
  if (deCuenta) {
    console.error('[mails] la cuenta de envío rechazó el pedido:', error.name, error.message)
    if (error.name !== 'rate_limit_exceeded') {
      await db.update(mailConfig).set({ ultimoError: error.message.slice(0, 300) }).where(eq(mailConfig.id, 1))
    }
    return 'cortar'
  }
  const intentos = e.intentos + 1
  await db.update(mailEnvios).set({ intentos, motivo: error.message.slice(0, 300) }).where(eq(mailEnvios.id, e.id))
  if (intentos >= MAX_INTENTOS || error.name === 'validation_error' || error.name === 'invalid_parameter') {
    await cerrar(e.id, 'fallido', error.message)
    await avanzarCadena(e, new Date())
  }
  return 'descartado'
}

/** Un mail suelto a un lead, desde la ficha. Sale en la próxima vuelta del motor. */
export async function encolarAMano(leadId: string, mailId: string, userId: string): Promise<void> {
  const [f] = await db
    .select({ email: contacts.email })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(and(eq(leads.id, leadId), isNull(leads.deletedAt)))
  const mail = await db.query.mails.findFirst({ where: and(eq(mails.id, mailId), isNull(mails.archivadoAt)) })
  if (!f) throw new NotFoundError('Lead')
  if (!mail) throw new NotFoundError('Mail')
  const email = normalizarEmail(f.email)
  if (!emailValido(email)) throw new ValidationError('El lead no tiene un mail válido')
  if ((await bajasEntre([email])).has(email)) throw new ValidationError('Esa dirección no recibe más mails')
  if (await yaLoRecibio(mailId, leadId, email, ['pendiente', ...ESTADOS_SALIDOS])) throw new ValidationError('Ese mail ya se le mandó o está por salir')
  await db.insert(mailEnvios).values({ leadId, mailId, email, asunto: mail.asunto, creadoPor: userId })
}

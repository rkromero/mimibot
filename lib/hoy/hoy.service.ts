import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm'
import type { Session } from 'next-auth'
import { db } from '@/db'
import { contacts, leads, pipelineStages, users } from '@/db/schema'
import { esRolVentas } from '@/lib/authz/roles'
import { addDaysStrAR, parseFechaAR, todayStrAR } from '@/lib/dates'
import { nombreLead } from '@/lib/clientes/nombre'
import { esperaDelLead } from '@/lib/leads/espera'
import { montoPropuestaSql } from '@/lib/leads/monto'
import { listarMuestrasPendientesAviso } from '@/lib/leads/muestra-despachada'
import { calendlyConectado, listarReservas } from '@/lib/calendly/api'
import { ordenarEsperas, type AlcanceHoy, type DatosHoy, type EsperaHoy, type PropuestaHoy, type ReunionHoy } from './tipos'

type User = Session['user']

/** Días antes del vencimiento en que una propuesta aparece en Hoy. */
export const DIAS_AVISO_PROPUESTA = 2
/** Quien escribió hace más que esto ya no es un pendiente de hoy: queda en el Inbox. */
export const DIAS_ESPERA_HOY = 14

/**
 * Condición sobre el dueño (columna con el id del usuario asignado). Ventas: lo
 * suyo. Gerente: lo de sus agentes. Admin: lo suyo y lo que no tiene a nadie, o todo.
 */
async function condicionDueno(user: User, alcance: AlcanceHoy, dueno: SQL): Promise<SQL> {
  if (esRolVentas(user.role)) return sql`${dueno} = ${user.id}::uuid`
  if (user.role === 'gerente') {
    const { getSessionContext } = await import('@/lib/territorios/context')
    const { agentesVisibles } = await getSessionContext(user)
    if (agentesVisibles.length === 0) return sql`false`
    return sql`${dueno} IN (${sql.join(agentesVisibles.map((id) => sql`${id}::uuid`), sql`, `)})`
  }
  return alcance === 'equipo' ? sql`true` : sql`(${dueno} = ${user.id}::uuid OR ${dueno} IS NULL)`
}

async function listarEsperas(cond: (dueno: SQL) => Promise<SQL>): Promise<EsperaHoy[]> {
  const dueno = sql.raw('(CASE WHEN c.cliente_id IS NOT NULL THEN cl.asignado_a ELSE l.assigned_to END)')
  const filas = await db.execute<Record<string, unknown>>(sql`
    SELECT c.id, CASE WHEN l.is_open THEN l.id END AS lead_id, c.cliente_id,
      CASE WHEN c.cliente_id IS NULL OR l.is_open THEN ct.name ELSE concat_ws(' ', cl.nombre, cl.apellido) END AS nombre,
      CASE WHEN c.cliente_id IS NULL OR l.is_open THEN l.empresa ELSE cl.empresa END AS empresa,
      m.body, m.content_type, (EXTRACT(EPOCH FROM m.sent_at) * 1000)::float8 AS enviado, COALESCE(l.is_open AND l.bot_enabled, false) AS bot,
      u.name AS asignado
    FROM conversations c
    LEFT JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
    LEFT JOIN contacts ct ON ct.id = l.contact_id
    LEFT JOIN clientes cl ON cl.id = c.cliente_id AND cl.deleted_at IS NULL
    LEFT JOIN users u ON u.id = ${dueno}
    JOIN LATERAL (
      SELECT body, content_type, direction, sent_at FROM messages
      WHERE conversation_id = c.id AND content_type <> 'internal_note'
      ORDER BY sent_at DESC LIMIT 1
    ) m ON m.direction = 'inbound'
    WHERE c.last_message_at >= ${new Date(Date.now() - DIAS_ESPERA_HOY * 86_400_000).toISOString()}::timestamp
      AND (l.is_open OR cl.id IS NOT NULL)
      AND ${await cond(dueno)}
  `)
  const ahora = new Date()
  const esperas = Array.from(filas as Iterable<Record<string, unknown>>).flatMap((f) => {
    const sentAt = new Date(Number(f.enviado))
    const lastMessage = { body: f.body as string | null, direction: 'inbound', sentAt }
    const estado = esperaDelLead({ isOpen: true, botEnabled: Boolean(f.bot), createdAt: sentAt, lastMessage }, ahora)
    if (estado?.tipo !== 'responder') return []
    return [{
      conversationId: String(f.id),
      leadId: (f.lead_id as string | null) ?? null,
      clienteId: (f.cliente_id as string | null) ?? null,
      nombre: nombreLead(f.nombre as string | null, f.empresa as string | null).principal,
      mensaje: f.body ? String(f.body) : ARCHIVO[String(f.content_type)] ?? 'Mandó un archivo',
      desde: sentAt.toISOString(),
      asignadoNombre: (f.asignado as string | null) ?? null,
    }]
  })
  return ordenarEsperas(esperas, ahora)
}
const ARCHIVO: Record<string, string> = { image: 'Mandó una imagen', audio: 'Mandó un audio', video: 'Mandó un video', document: 'Mandó un documento' }

async function listarLlamados(user: User, cond: (dueno: SQL) => Promise<SQL>): Promise<DatosHoy['llamar']> {
  const hoy = todayStrAR()
  const filas = await db
    .select({
      leadId: leads.id,
      contacto: contacts.name,
      empresa: leads.empresa,
      telefono: contacts.phone,
      fecha: leads.recordatorioAt,
      nota: leads.recordatorioNota,
      etapa: pipelineStages.name,
      etapaColor: pipelineStages.color,
      asignadoNombre: users.name,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .leftJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
    .leftJoin(users, eq(leads.assignedTo, users.id))
    .where(and(
      eq(leads.isOpen, true), isNull(leads.deletedAt), isNotNull(leads.recordatorioAt), lte(leads.recordatorioAt, hoy),
      or(await cond(sql`${leads.assignedTo}`), eq(leads.recordatorioPor, user.id)),
    ))
    .orderBy(asc(leads.recordatorioAt), asc(contacts.name))
    .limit(200)
  return filas.map(({ contacto, empresa, ...f }) => ({
    ...f,
    nombre: nombreLead(contacto, empresa).principal,
    fecha: f.fecha ?? hoy,
    vencido: (f.fecha ?? hoy) < hoy,
  }))
}

async function listarPropuestasPorVencer(cond: (dueno: SQL) => Promise<SQL>): Promise<PropuestaHoy[]> {
  // Cuenta la última propuesta enviada de cada lead: si ya se mandó otra, la vieja no importa
  const vigente = sql<string>`(
    SELECT p.vigente_hasta::text FROM propuestas p
    WHERE p.lead_id = ${leads.id} AND p.deleted_at IS NULL AND p.estado = 'enviada'
    ORDER BY p.updated_at DESC LIMIT 1
  )`
  const filas = await db
    .select({ leadId: leads.id, contacto: contacts.name, empresa: leads.empresa, monto: montoPropuestaSql(), vigenteHasta: vigente, asignadoNombre: users.name })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .leftJoin(users, eq(leads.assignedTo, users.id))
    .where(and(
      eq(leads.isOpen, true), isNull(leads.deletedAt),
      sql`${vigente} BETWEEN ${todayStrAR()} AND ${addDaysStrAR(DIAS_AVISO_PROPUESTA)}`,
      await cond(sql`${leads.assignedTo}`),
    ))
    .orderBy(vigente)
    .limit(200)
  return filas.map(({ contacto, empresa, monto, ...f }) => ({
    ...f, monto: monto === null ? null : Number(monto), nombre: nombreLead(contacto, empresa).principal,
  }))
}

/** La agenda es una sola y la ve solo el admin. Si Calendly no contesta, el resto de la pantalla se muestra igual. */
async function listarReunionesHoy(user: User): Promise<ReunionHoy[]> {
  if (user.role !== 'admin' || !calendlyConectado()) return []
  try {
    const reservas = await listarReservas(parseFechaAR(todayStrAR()), parseFechaAR(addDaysStrAR(1)))
    return reservas
      .filter((r) => r.estado === 'activa' && Date.parse(r.fin) >= Date.now())
      .sort((a, b) => a.inicio.localeCompare(b.inicio))
      .map((r) => ({ uri: r.uri, nombre: r.nombre ?? r.email ?? 'Sin nombre', inicio: r.inicio, meet: r.meet, leadId: r.leadId }))
  } catch (err) {
    console.error('[hoy] no se pudieron leer las reuniones:', err)
    return []
  }
}

export async function datosHoy(user: User, alcance: AlcanceHoy): Promise<DatosHoy> {
  const cond = (dueno: SQL) => condicionDueno(user, alcance, dueno)
  const [esperan, llamar, todasLasMuestras, propuestas, reuniones] = await Promise.all([
    listarEsperas(cond),
    listarLlamados(user, cond),
    listarMuestrasPendientesAviso(user),
    listarPropuestasPorVencer(cond),
    listarReunionesHoy(user),
  ])
  let muestras = todasLasMuestras
  if (user.role === 'admin' && alcance === 'mio' && muestras.length > 0) {
    const propias = await db.select({ id: leads.id }).from(leads).where(and(
      inArray(leads.id, muestras.map((m) => m.leadId)), await cond(sql`${leads.assignedTo}`),
    ))
    const ids = new Set(propias.map((p) => p.id))
    muestras = muestras.filter((m) => ids.has(m.leadId))
  }
  return {
    esperan, llamar, muestras, propuestas, reuniones,
    total: esperan.length + llamar.length + muestras.length + propuestas.length + reuniones.length,
  }
}

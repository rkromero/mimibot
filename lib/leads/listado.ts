/**
 * Leads del Pipeline (tablero y Listado): siempre de a páginas y con los datos
 * que se ven en la tarjeta. Los totales por etapa van aparte, en una consulta.
 */
import { and, desc, eq, getTableColumns, inArray, isNotNull, isNull, lte, sql, type SQL } from 'drizzle-orm'
import type { Session } from 'next-auth'
import { db } from '@/db'
import { contacts, conversations, leads, leadTags, messages, pipelineStages, tags, users } from '@/db/schema'
import { esRolVentas } from '@/lib/authz/roles'
import { condicionBusquedaLead } from '@/lib/clientes/busqueda'
import { todayStrAR } from '@/lib/dates'
import type { LeadFilters } from '@/lib/validations/lead'
import { esperaDelLead } from './espera'
import { montoPropuestaSql } from './monto'

export type EtapaCierre = { isTerminal: boolean; isWon: boolean }
export type TotalesEtapas = Record<string, { total: number; monto: number }>

type Cursor = { fecha: string; id: string }
const codificar = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')
function decodificar(crudo: string | null): Cursor | null {
  if (!crudo) return null
  try {
    const c = JSON.parse(Buffer.from(crudo, 'base64url').toString()) as Cursor
    return Number.isNaN(Date.parse(c.fecha)) ? null : c
  } catch {
    return null
  }
}

/** El último mensaje de la charla del lead, sin las notas internas. */
const ultimoMensaje = sql`${messages.id} = (
  SELECT id FROM messages
  WHERE conversation_id = ${conversations.id} AND content_type <> 'internal_note'
  ORDER BY sent_at DESC LIMIT 1
)`

/** Alcance por rol + filtros del Pipeline. Null si el usuario no puede ver ningún lead. */
export async function condicionesLeads(user: Session['user'], f: LeadFilters): Promise<SQL[] | null> {
  const conds: SQL[] = [isNull(leads.deletedAt)]

  if (esRolVentas(user.role)) {
    conds.push(eq(leads.assignedTo, user.id))
  } else if (user.role === 'gerente') {
    const { getSessionContext } = await import('@/lib/territorios/context')
    const { agentesVisibles } = await getSessionContext(user)
    if (agentesVisibles.length === 0) return null
    conds.push(f.agentId && agentesVisibles.includes(f.agentId)
      ? eq(leads.assignedTo, f.agentId)
      : inArray(leads.assignedTo, agentesVisibles))
  } else if (f.agentId) {
    conds.push(eq(leads.assignedTo, f.agentId))
  }

  if (f.source) conds.push(eq(leads.source, f.source))
  if (f.canal) conds.push(sql`${leads.customFields}->>'canal_origen' = ${f.canal}`)
  if (f.arquetipo) conds.push(sql`${leads.customFields}->>'arquetipo' = ${f.arquetipo}`)
  if (f.recordatorio) {
    conds.push(isNotNull(leads.recordatorioAt))
    if (f.recordatorio === 'hoy') conds.push(lte(leads.recordatorioAt, todayStrAR()))
  }
  if (f.muestra === 'sin_avisar') conds.push(isNotNull(leads.muestraEntregadaAt), isNull(leads.muestraAvisadaAt))
  if (f.tagId) {
    conds.push(sql`EXISTS (SELECT 1 FROM ${leadTags} WHERE ${leadTags.leadId} = ${leads.id} AND ${leadTags.tagId} = ${f.tagId})`)
  }
  const porTexto = f.search ? condicionBusquedaLead(f.search) : undefined
  if (porTexto) conds.push(porTexto)

  if (f.espera === 'responder') {
    const ids = await idsQueEsperan(conds)
    conds.push(ids.length > 0 ? inArray(leads.id, ids) : sql`false`)
  }
  return conds
}

/** Misma regla que el rojo de la tarjeta (un "gracias" no espera respuesta), por eso se resuelve acá y no en SQL. */
async function idsQueEsperan(conds: SQL[]): Promise<string[]> {
  const filas = await db
    .select({ id: leads.id, botEnabled: leads.botEnabled, createdAt: leads.createdAt, body: messages.body, sentAt: messages.sentAt })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .innerJoin(conversations, eq(conversations.leadId, leads.id))
    .innerJoin(messages, ultimoMensaje)
    .where(and(...conds, eq(leads.isOpen, true), eq(messages.direction, 'inbound')))
  return filas
    .filter((f) => esperaDelLead({ ...f, isOpen: true, lastMessage: { body: f.body, direction: 'inbound', sentAt: f.sentAt } })?.tipo === 'responder')
    .map((f) => f.id)
}

/** Leads y plata en propuestas de cada etapa. Ganado y Perdido cuentan los cerrados, sin plata. */
export async function totalesPorEtapa(conds: SQL[]): Promise<TotalesEtapas> {
  const filas = await db
    .select({
      stageId: leads.stageId,
      total: sql<number>`count(*)::int`,
      monto: sql<number>`COALESCE(sum(CASE WHEN ${pipelineStages.isTerminal} THEN 0 ELSE ${montoPropuestaSql()} END), 0)::float8`,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
    .where(and(...conds, sql`(${leads.isOpen} OR ${pipelineStages.isTerminal})`))
    .groupBy(leads.stageId)
  return Object.fromEntries(filas.map((f) => [f.stageId, { total: f.total, monto: f.monto }]))
}

type Pagina = {
  conds: SQL[]
  /** Etapa de cierre elegida: trae los cerrados, del cierre más nuevo al más viejo */
  etapa?: EtapaCierre | null
  /** Un solo lead, abierto o cerrado */
  leadId?: string
  limite: number
  cursor?: string | null
}

// Las notas y los datos del formulario no se ven en la tarjeta y son lo que más pesa
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { notes: _notas, customFields: _campos, ...columnasLead } = getTableColumns(leads)

export async function paginaDeLeads({ conds, etapa, leadId, limite, cursor }: Pagina) {
  const cerrados = !!etapa?.isTerminal
  // Los cerrados antes de existir won_at / perdido_at usan updated_at
  const fechaCierre = sql`CASE WHEN ${leads.isOpen} THEN NULL ELSE coalesce(${leads.wonAt}, ${leads.perdidoAt}, ${leads.updatedAt}) END`
  const fechaOrden = (cerrados
    ? sql`date_trunc('milliseconds', coalesce(${etapa.isWon ? leads.wonAt : leads.perdidoAt}, ${leads.updatedAt}))`
    : sql`date_trunc('milliseconds', ${leads.updatedAt})`
  ).mapWith(leads.updatedAt)

  const where = [...conds]
  if (leadId) where.push(eq(leads.id, leadId))
  else if (!cerrados) where.push(eq(leads.isOpen, true))
  const desde = decodificar(cursor ?? null)
  if (desde) {
    where.push(sql`(${fechaOrden} < ${desde.fecha} OR (${fechaOrden} = ${desde.fecha} AND ${leads.id} < ${desde.id}::uuid))`)
  }

  const filas = await db
    .select({
      lead: columnasLead,
      arquetipo: sql<string | null>`${leads.customFields}->>'arquetipo'`,
      fechaOrden,
      cierreAt: cerrados ? fechaOrden : fechaCierre.mapWith(leads.updatedAt),
      montoPropuesta: montoPropuestaSql(),
      contact: { id: contacts.id, name: contacts.name, phone: contacts.phone, email: contacts.email },
      stage: pipelineStages,
      assignedUser: { id: users.id, name: users.name, avatarColor: users.avatarColor },
      unreadCount: conversations.unreadCount,
      body: messages.body,
      contentType: messages.contentType,
      sentAt: messages.sentAt,
      direction: messages.direction,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
    .leftJoin(users, eq(leads.assignedTo, users.id))
    .leftJoin(conversations, eq(conversations.leadId, leads.id))
    .leftJoin(messages, ultimoMensaje)
    .where(and(...where))
    .orderBy(desc(fechaOrden), desc(leads.id))
    .limit(limite + 1)

  const pagina = filas.slice(0, limite)
  const ultima = pagina.at(-1)

  const ids = pagina.map((r) => r.lead.id)
  const etiquetas = ids.length > 0
    ? await db
        .select({ leadId: leadTags.leadId, tag: tags })
        .from(leadTags)
        .innerJoin(tags, eq(leadTags.tagId, tags.id))
        .where(inArray(leadTags.leadId, ids))
    : []

  return {
    data: pagina.map((r) => ({
      ...r.lead,
      customFields: r.arquetipo ? { arquetipo: r.arquetipo } : {},
      montoPropuesta: r.montoPropuesta,
      cierreAt: r.cierreAt,
      contact: r.contact,
      stage: r.stage,
      assignedUser: r.assignedUser,
      tags: etiquetas.filter((t) => t.leadId === r.lead.id).map((t) => t.tag),
      unreadCount: r.unreadCount ?? 0,
      // Por fecha y no por texto: una imagen o un audio sin cuerpo también cuentan
      lastMessage: r.sentAt ? { body: r.body, contentType: r.contentType, sentAt: r.sentAt, direction: r.direction } : null,
    })),
    nextCursor: filas.length > limite && ultima
      ? codificar({ fecha: ultima.fechaOrden.toISOString(), id: ultima.lead.id })
      : null,
  }
}

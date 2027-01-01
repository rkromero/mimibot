/**
 * Buscador de clientes: sin distinguir mayúsculas ni acentos, con las palabras
 * en cualquier orden y repartidas entre campos ("ana espiga" encuentra a Ana
 * García de Panadería La Espiga). Incluye la marca y el contacto del lead de
 * origen, que pueden no estar copiados en la ficha.
 */
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { clientes, contacts, conversations, leads, pipelineStages } from '@/db/schema'
import { esRolVentas } from '@/lib/authz/roles'
import type { SessionContext } from '@/lib/territorios/context'

const MAX_PALABRAS = 8

export function normalizarBusqueda(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

export function palabrasBusqueda(texto: string): string[] {
  return normalizarBusqueda(texto).split(/\s+/).filter(Boolean).slice(0, MAX_PALABRAS)
}

/** Dígitos de un teléfono o CUIT escrito con espacios o guiones; null si hay letras. */
export function digitosBusqueda(texto: string): string | null {
  if (/[^\d\s()+.\-/]/.test(texto)) return null
  const digitos = texto.replace(/\D/g, '')
  return digitos.length >= 3 ? digitos : null
}

const patron = (palabra: string) => `%${palabra.replace(/[\\%_]/g, '\\$&')}%`

const textoSql = (partes: SQL[]): SQL =>
  sql`translate(lower(concat_ws(' ', ${sql.join(partes, sql`, `)})), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc')`

const soloDigitos = (partes: SQL[]): SQL =>
  sql`concat_ws(' ', ${sql.join(partes.map((p) => sql`regexp_replace(${p}, '[^0-9]', '', 'g')`), sql`, `)})`

function coincide(texto: string, campos: SQL[], numericos: SQL[]): SQL | undefined {
  const palabras = palabrasBusqueda(texto)
  if (palabras.length === 0) return undefined
  const porPalabras = and(...palabras.map((p) => sql`${textoSql(campos)} LIKE ${patron(p)}`))
  const digitos = digitosBusqueda(texto)
  return digitos ? or(porPalabras, sql`${soloDigitos(numericos)} LIKE ${`%${digitos}%`}`) : porPalabras
}

/** Condición sobre `clientes`; undefined si no hay nada que buscar. */
export function condicionBusquedaCliente(texto: string): SQL | undefined {
  const delLead = sql`(
    SELECT concat_ws(' ', l.empresa, ct.name) FROM leads l JOIN contacts ct ON ct.id = l.contact_id
    WHERE l.id = ${clientes.leadId}
  )`
  return coincide(
    texto,
    [
      sql`${clientes.nombre}`, sql`${clientes.apellido}`, sql`${clientes.empresa}`, sql`${clientes.email}`,
      sql`${clientes.telefono}`, sql`${clientes.cuit}`, sql`${clientes.direccion}`, sql`${clientes.localidad}`,
      delLead,
    ],
    [sql`${clientes.telefono}`, sql`${clientes.cuit}`],
  )
}

/** Condición sobre `leads` con `contacts` unido; undefined si no hay nada que buscar. */
export function condicionBusquedaLead(texto: string): SQL | undefined {
  return coincide(
    texto,
    [sql`${contacts.name}`, sql`${leads.empresa}`, sql`${contacts.email}`, sql`${contacts.phone}`, sql`${leads.cuit}`],
    [sql`${contacts.phone}`, sql`${leads.cuit}`],
  )
}

/**
 * Condición del buscador del Inbox sobre `conversations` con lead, contacto y
 * cliente unidos: por nombre, marca o teléfono, o por algo escrito en la charla.
 */
export function condicionBusquedaConversacion(texto: string): SQL | undefined {
  const porPersona = coincide(
    texto,
    [
      sql`${contacts.name}`, sql`${leads.empresa}`, sql`${contacts.phone}`,
      sql`${clientes.nombre}`, sql`${clientes.apellido}`, sql`${clientes.empresa}`, sql`${clientes.telefono}`,
    ],
    [sql`${contacts.phone}`, sql`${clientes.telefono}`],
  )
  const frase = normalizarBusqueda(texto)
  if (frase.length < 3) return porPersona
  return or(porPersona, sql`EXISTS (
    SELECT 1 FROM messages m WHERE m.conversation_id = ${conversations.id} AND ${textoSql([sql`m.body`])} LIKE ${patron(frase)}
  )`)
}

export type LeadEncontrado = {
  id: string
  contactId: string
  nombre: string
  empresa: string | null
  etapa: string
}

/** Leads del pipeline que coinciden y todavía no tienen ficha de cliente. */
export async function buscarLeadsSinCliente(ctx: SessionContext, texto: string, limite: number): Promise<LeadEncontrado[]> {
  const condicion = condicionBusquedaLead(texto)
  if (!condicion) return []

  // Mismo alcance que el pipeline
  let alcance: SQL | undefined
  if (esRolVentas(ctx.role)) alcance = eq(leads.assignedTo, ctx.userId)
  else if (ctx.role === 'gerente') {
    if (ctx.agentesVisibles.length === 0) return []
    alcance = inArray(leads.assignedTo, ctx.agentesVisibles)
  } else if (ctx.role !== 'admin') return []

  return db
    .select({
      id: leads.id,
      contactId: contacts.id,
      nombre: contacts.name,
      empresa: leads.empresa,
      etapa: pipelineStages.name,
    })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId))
    .where(and(
      isNull(leads.deletedAt),
      alcance,
      condicion,
      sql`NOT EXISTS (SELECT 1 FROM clientes c WHERE c.lead_id = ${leads.id} AND c.deleted_at IS NULL)`,
    ))
    .orderBy(desc(leads.isOpen), desc(leads.updatedAt))
    .limit(limite)
}

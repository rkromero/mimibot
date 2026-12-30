/**
 * Reuniones agendadas por Calendly (ver lib/leads/camino.ts).
 *
 * Cada dos minutos se leen las reservas (lib/calendly/api.ts): las nuevas se
 * asocian al lead y se guarda la fecha en customFields; si se cancelan, se saca.
 * El historial del lead guarda el id de cada reserva, así ninguna se procesa
 * dos veces aunque el server se reinicie.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { activityLog, clientes, contacts, conversations, leads, leadTags, pipelineStages, tags } from '@/db/schema'
import { listarReservas, type Reserva } from '@/lib/calendly/api'
import { dejarNotaInternaBot } from '@/lib/claude/bot-alertas'
import { assignLeadByRule } from '@/lib/assignment'
import { asegurarConversacionLead } from '@/lib/inbox/conversacion-lead'
import { publishCrmEvent } from '@/lib/realtime/broker'
import { toWhatsappE164, ultimos10 } from '@/lib/whatsapp/phone'
import { TAG_REUNION_AGENDADA } from './camino'
import { TAG_POR_CANAL } from './canal'
import { agregarTagALead } from './tags'

type Lead = typeof leads.$inferSelect

export type ResultadoReserva = 'registrada' | 'cancelada' | 'sin_lead' | 'ignorada'

function fechaAR(iso: string): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(iso))
}

const contactoDe = (p: Reserva) => {
  const tel = p.respuestas.find((r) => /whats|tel[eé]fono|celular/i.test(r.pregunta))?.respuesta
  return { phone: toWhatsappE164(tel), email: p.email }
}

/** Por id (la web lo manda en utm_content), si no por WhatsApp y si no por mail. */
async function buscarLead(p: Reserva): Promise<Lead | null> {
  const id = p.leadId
  if (id && z.string().uuid().safeParse(id).success) {
    const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, id), isNull(leads.deletedAt)) })
    if (lead) return lead
  }
  const { phone, email } = contactoDe(p)
  const criterios = [
    phone ? eq(contacts.phone, phone) : null,
    email ? sql`lower(${contacts.email}) = ${email}` : null,
  ]
  for (const criterio of criterios) {
    if (!criterio) continue
    const [fila] = await db
      .select({ lead: leads })
      .from(leads)
      .innerJoin(contacts, eq(contacts.id, leads.contactId))
      .where(and(criterio, eq(leads.isOpen, true), isNull(leads.deletedAt)))
      .orderBy(desc(leads.createdAt))
      .limit(1)
    if (fila) return fila.lead
  }
  return null
}

/**
 * Reservó sin haber pasado por el formulario ni por WhatsApp: se crea el lead.
 * Si el teléfono es de un cliente, no: ya está cargado como cliente.
 */
async function crearLeadDesdeReserva(p: Reserva): Promise<Lead | null> {
  const { phone, email } = contactoDe(p)
  if (!phone && !email) return null
  if (phone) {
    const cliente = await db.query.clientes.findFirst({
      where: and(
        isNull(clientes.deletedAt),
        sql`right(regexp_replace(${clientes.telefono}, '[^0-9]', '', 'g'), 10) = ${ultimos10(phone)}`,
      ),
      columns: { id: true },
    })
    if (cliente) return null
  }
  const etapa = await db.query.pipelineStages.findFirst({ where: eq(pipelineStages.slug, 'nuevo') })
    ?? await db.query.pipelineStages.findFirst({ orderBy: [asc(pipelineStages.position)] })
  if (!etapa) throw new Error('Pipeline no configurado')

  let contacto = phone ? await db.query.contacts.findFirst({ where: eq(contacts.phone, phone) }) : undefined
  if (!contacto) {
    const nombre = p.nombre?.slice(0, 200) || email || phone!
    contacto = (await db.insert(contacts).values({ name: nombre, phone, email }).returning())[0]!
  }
  const proyecto = p.respuestas.map((r) => r.respuesta).join('\n').slice(0, 2000)
  const [lead] = await db.insert(leads).values({
    contactId: contacto.id,
    stageId: etapa.id,
    assignedTo: await assignLeadByRule(),
    source: 'manual',
    notes: [p.desdeCrm
      ? 'Reunión cargada desde el CRM.'
      : 'Reservó una reunión directo en Calendly, sin pasar por el formulario.', proyecto].filter(Boolean).join('\n\n'),
    customFields: p.desdeCrm ? {} : { canal_origen: 'Calendly directo' },
    botEnabled: true,
  }).returning()
  await db.insert(activityLog).values({ leadId: lead!.id, action: 'lead_created', metadata: { source: 'calendly' } })
  if (!p.desdeCrm) await agregarTagALead(lead!.id, TAG_POR_CANAL['Calendly directo'])
  if (phone) await asegurarConversacionLead(lead!.id, phone)
  return lead!
}

async function anotar(lead: Lead, reservaUri: string, motivo: string, texto: string): Promise<void> {
  await db.insert(activityLog).values({
    leadId: lead.id,
    action: 'note_added',
    metadata: { sistema: true, motivo, texto, reservaUri },
  })
  const conv = await db.query.conversations.findFirst({
    where: eq(conversations.leadId, lead.id),
    columns: { id: true },
  })
  if (conv) await dejarNotaInternaBot({ leadId: lead.id, conversationId: conv.id, assignedTo: lead.assignedTo, texto })
  await publishCrmEvent({
    type: 'lead_updated',
    leadId: lead.id,
    assignedTo: lead.assignedTo,
    oldAssigned: lead.assignedTo,
    stageId: lead.stageId,
    oldStageId: lead.stageId,
  })
}

/** Lead en el que quedó anotada cada reserva. */
export async function leadsDeReservas(uris: string[]): Promise<Map<string, string>> {
  if (uris.length === 0) return new Map()
  const uri = sql<string>`${activityLog.metadata}->>'reservaUri'`
  const filas = await db
    .select({ uri, leadId: activityLog.leadId })
    .from(activityLog)
    .where(and(eq(activityLog.action, 'note_added'), inArray(uri, uris)))
  return new Map(filas.map((f) => [f.uri, f.leadId]))
}

/** Si cambió el horario, el lead es el de la reserva anterior. */
async function registrar(p: Reserva, leadAnterior: string | undefined): Promise<ResultadoReserva> {
  const lead = await buscarLead(leadAnterior ? { ...p, leadId: leadAnterior } : p) ?? await crearLeadDesdeReserva(p)
  if (!lead) return 'sin_lead'
  const datos = { reunionAgendadaAt: p.inicio, reunionCalendlyUri: p.uri, reunionLink: p.meet }
  await db.update(leads)
    .set({ customFields: sql`${leads.customFields} || ${JSON.stringify(datos)}::jsonb`, updatedAt: new Date() })
    .where(eq(leads.id, lead.id))
  await agregarTagALead(lead.id, TAG_REUNION_AGENDADA)
  await anotar(lead, p.uri, 'reunion_agendada', p.anteriorUri
    ? `Cambió el horario de la reunión: ahora es el ${fechaAR(p.inicio)}.`
    : `Agendó una reunión por Calendly: ${fechaAR(p.inicio)}.`)
  return 'registrada'
}

/**
 * Al cambiar el horario, Calendly cancela la reserva vieja y crea otra: solo
 * cuenta la cancelación de la reserva que está vigente en el lead.
 */
async function cancelar(p: Reserva, leadId: string): Promise<ResultadoReserva> {
  const [lead] = await db.update(leads)
    .set({
      customFields: sql`${leads.customFields} - 'reunionAgendadaAt' - 'reunionCalendlyUri' - 'reunionLink'`,
      updatedAt: new Date(),
    })
    .where(and(eq(leads.id, leadId), sql`${leads.customFields}->>'reunionCalendlyUri' = ${p.uri}`))
    .returning()
  if (!lead) return 'ignorada'

  const tag = await db.query.tags.findFirst({ where: eq(tags.name, TAG_REUNION_AGENDADA), columns: { id: true } })
  if (tag) await db.delete(leadTags).where(and(eq(leadTags.leadId, lead.id), eq(leadTags.tagId, tag.id)))
  await anotar(lead, p.uri, 'reunion_cancelada', `Se canceló la reunión de Calendly del ${fechaAR(p.inicio)}.`)
  return 'cancelada'
}

/** Pasa las reservas al CRM. Devuelve cuántas cambiaron algo. */
export async function procesarReservas(reservas: Reserva[]): Promise<number> {
  const anotadas = await leadsDeReservas(reservas.flatMap((r) => (r.anteriorUri ? [r.uri, r.anteriorUri] : [r.uri])))
  let cambios = 0
  for (const r of reservas) {
    const leadId = anotadas.get(r.uri)
    try {
      let resultado: ResultadoReserva = 'ignorada'
      if (r.estado === 'activa' && !leadId) resultado = await registrar(r, anotadas.get(r.anteriorUri ?? ''))
      if (r.estado === 'cancelada' && leadId) resultado = await cancelar(r, leadId)
      if (resultado === 'registrada' || resultado === 'cancelada') cambios++
    } catch (err) {
      // Una reserva con problemas no frena a las demás; se reintenta en la próxima vuelta
      console.error('[calendly] no se pudo procesar la reserva:', r.uri, err)
    }
  }
  return cambios
}

const DIA_MS = 86_400_000
let enCurso: Promise<number> | null = null

/** Una sola lectura a la vez: el programador y la pantalla pueden pedirla juntos. */
export function sincronizarReservas(): Promise<number> {
  if (enCurso) return enCurso
  const vuelta = listarReservas(new Date(Date.now() - DIA_MS), new Date(Date.now() + 90 * DIA_MS))
    .then(procesarReservas)
    .finally(() => { enCurso = null })
  enCurso = vuelta
  return vuelta
}

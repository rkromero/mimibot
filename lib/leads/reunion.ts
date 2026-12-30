/**
 * Reuniones agendadas por Calendly (ver lib/leads/camino.ts).
 *
 * El webhook asocia la reserva al lead y guarda la fecha en customFields; si se
 * cancela, la saca.
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { activityLog, clientes, contacts, conversations, leads, leadTags, pipelineStages, tags } from '@/db/schema'
import { dejarNotaInternaBot } from '@/lib/claude/bot-alertas'
import { assignLeadByRule } from '@/lib/assignment'
import { asegurarConversacionLead } from '@/lib/inbox/conversacion-lead'
import { publishCrmEvent } from '@/lib/realtime/broker'
import { toWhatsappE164, ultimos10 } from '@/lib/whatsapp/phone'
import { TAG_REUNION_AGENDADA } from './camino'
import { TAG_POR_CANAL } from './canal'
import { agregarTagALead } from './tags'

export const eventoCalendlySchema = z.object({
  event: z.string(),
  payload: z.object({
    uri: z.string().min(1),
    email: z.string().nullish(),
    name: z.string().nullish(),
    rescheduled: z.boolean().nullish(),
    questions_and_answers: z
      .array(z.object({ question: z.string().nullish(), answer: z.string().nullish() }))
      .nullish(),
    tracking: z.object({ utm_content: z.string().nullish() }).nullish(),
    scheduled_event: z.object({ start_time: z.string().datetime({ offset: true }) }),
  }),
})

type EventoCalendly = z.infer<typeof eventoCalendlySchema>
type Reserva = EventoCalendly['payload']
type Lead = typeof leads.$inferSelect

export type ResultadoCalendly = 'registrada' | 'cancelada' | 'sin_lead' | 'ignorado'

const campos = (lead: Lead) => (lead.customFields ?? {}) as Record<string, unknown>

function fechaAR(iso: string): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(iso))
}

const contactoDe = (p: Reserva) => {
  const tel = p.questions_and_answers?.find((q) => /whats|tel[eé]fono|celular/i.test(q.question ?? ''))?.answer
  return { phone: toWhatsappE164(tel), email: p.email?.trim().toLowerCase() || null }
}

/** Por id (la web lo manda en utm_content), si no por WhatsApp y si no por mail. */
async function buscarLead(p: Reserva): Promise<Lead | null> {
  const id = p.tracking?.utm_content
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
    const nombre = p.name?.trim().slice(0, 200) || email || phone!
    contacto = (await db.insert(contacts).values({ name: nombre, phone, email }).returning())[0]!
  }
  const proyecto = p.questions_and_answers?.map((q) => q.answer?.trim()).filter(Boolean).join('\n').slice(0, 2000)
  const [lead] = await db.insert(leads).values({
    contactId: contacto.id,
    stageId: etapa.id,
    assignedTo: await assignLeadByRule(),
    source: 'manual',
    notes: ['Reservó una reunión directo en Calendly, sin pasar por el formulario.', proyecto].filter(Boolean).join('\n\n'),
    customFields: { canal_origen: 'Calendly directo' },
    botEnabled: true,
  }).returning()
  await db.insert(activityLog).values({ leadId: lead!.id, action: 'lead_created', metadata: { source: 'calendly' } })
  await agregarTagALead(lead!.id, TAG_POR_CANAL['Calendly directo'])
  if (phone) await asegurarConversacionLead(lead!.id, phone)
  return lead!
}

async function anotar(lead: Lead, motivo: string, texto: string): Promise<void> {
  await db.insert(activityLog).values({
    leadId: lead.id,
    action: 'note_added',
    metadata: { sistema: true, motivo, texto },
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

export async function procesarEventoCalendly(evento: EventoCalendly): Promise<ResultadoCalendly> {
  const { event, payload } = evento
  if (event !== 'invitee.created' && event !== 'invitee.canceled') return 'ignorado'

  const lead = await buscarLead(payload)
    ?? (event === 'invitee.created' ? await crearLeadDesdeReserva(payload) : null)
  if (!lead) return 'sin_lead'
  const inicio = payload.scheduled_event.start_time

  if (event === 'invitee.created') {
    if (campos(lead)['reunionCalendlyUri'] === payload.uri) return 'ignorado' // reintento
    const datos = { reunionAgendadaAt: inicio, reunionCalendlyUri: payload.uri }
    await db.update(leads)
      .set({ customFields: sql`${leads.customFields} || ${JSON.stringify(datos)}::jsonb`, updatedAt: new Date() })
      .where(eq(leads.id, lead.id))
    await agregarTagALead(lead.id, TAG_REUNION_AGENDADA)
    await anotar(lead, 'reunion_agendada', `Agendó una reunión por Calendly: ${fechaAR(inicio)}.`)
    return 'registrada'
  }

  // Al reprogramar, Calendly cancela la reserva vieja y crea otra: solo cuenta
  // la cancelación de la reserva que está vigente en el lead.
  if (payload.rescheduled) return 'ignorado'
  const [cancelado] = await db.update(leads)
    .set({
      customFields: sql`${leads.customFields} - 'reunionAgendadaAt' - 'reunionCalendlyUri'`,
      updatedAt: new Date(),
    })
    .where(and(eq(leads.id, lead.id), sql`${leads.customFields}->>'reunionCalendlyUri' = ${payload.uri}`))
    .returning({ id: leads.id })
  if (!cancelado) return 'ignorado'

  const tag = await db.query.tags.findFirst({ where: eq(tags.name, TAG_REUNION_AGENDADA), columns: { id: true } })
  if (tag) await db.delete(leadTags).where(and(eq(leadTags.leadId, lead.id), eq(leadTags.tagId, tag.id)))
  await anotar(lead, 'reunion_cancelada', `Canceló la reunión de Calendly del ${fechaAR(inicio)}.`)
  return 'cancelada'
}

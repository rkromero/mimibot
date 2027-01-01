/**
 * Historia del lead en una sola línea de tiempo: lo que hizo el equipo, lo que
 * hizo el sistema, las notas internas del chat, los mails y los pedidos.
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { activityLog, conversations, mailEnvios, mails, messages, pedidos, pipelineStages, users } from '@/db/schema'
import { ESTADOS_SALIDOS } from '@/lib/mails/reglas'
import { labelMotivoPerdida } from './motivos-perdida'

export type TipoEvento = 'etapa' | 'nota' | 'propuesta' | 'pedido' | 'mail' | 'sistema'
export type EventoHistoria = { id: string; tipo: TipoEvento; titulo: string; detalle: string | null; quien: string | null; fecha: string }

const MAXIMO = 100
const MINUTO = 60_000

type Meta = Record<string, unknown>
const texto = (m: Meta, clave: string): string | null => (typeof m[clave] === 'string' && m[clave] ? m[clave] as string : null)

type Nombres = { etapas: Map<string, string>; personas: Map<string, string | null> }
type FilaActividad = { id: string; action: string; metadata: unknown; createdAt: Date; quien: string | null }

/** Null si no le sirve a una persona (recordatorios internos del seguimiento automático). */
export function eventoDeActividad(a: FilaActividad, n: Nombres): EventoHistoria | null {
  const m = (a.metadata ?? {}) as Meta
  const base = { id: a.id, quien: a.quien, fecha: a.createdAt.toISOString(), detalle: null as string | null }
  const etapa = (clave: string) => n.etapas.get(String(m[clave])) ?? null
  switch (a.action) {
    case 'lead_created': return { ...base, tipo: 'sistema', titulo: 'Entró el lead' }
    case 'stage_changed': {
      const motivo = texto(m, 'motivoPerdida')
      return {
        ...base, tipo: 'etapa',
        titulo: etapa('toStageId') ? `Pasó a ${etapa('toStageId')}` : 'Cambió de etapa',
        detalle: motivo ? [labelMotivoPerdida(motivo), texto(m, 'detalle')].filter(Boolean).join(': ') : null,
      }
    }
    case 'assigned': {
      const persona = n.personas.get(String(m['assignedTo']))
      return { ...base, tipo: 'sistema', titulo: persona ? `Asignado a ${persona}` : 'Asignado' }
    }
    case 'unassigned': return { ...base, tipo: 'sistema', titulo: 'Quedó sin asignar' }
    case 'note_added': return m['sistema'] && !texto(m, 'texto') ? null : { ...base, tipo: m['sistema'] ? 'sistema' : 'nota', titulo: texto(m, 'texto') ?? 'Nota' }
    case 'bot_handoff': return { ...base, tipo: 'sistema', titulo: 'El bot lo pasó a una persona' }
    case 'bot_enabled': return { ...base, tipo: 'sistema', titulo: 'Se prendió el bot' }
    case 'bot_disabled': return { ...base, tipo: 'sistema', titulo: 'Se apagó el bot' }
    case 'follow_up_sent': return { ...base, tipo: 'sistema', titulo: 'Se le mandó un seguimiento automático' }
    case 'propuesta_enviada': return { ...base, tipo: 'propuesta', titulo: m['numero'] ? `Propuesta ${String(m['numero'])} enviada` : 'Propuesta enviada' }
    case 'propuesta_eliminada': return { ...base, tipo: 'propuesta', titulo: m['numero'] ? `Propuesta ${String(m['numero'])} eliminada` : 'Propuesta eliminada' }
    default: return null // los pedidos de muestra salen de los pedidos; el resto es interno
  }
}

/** Del más nuevo al más viejo, sin repetir lo que se guarda en el chat y en la actividad a la vez. */
export function unirHistoria(eventos: EventoHistoria[]): EventoHistoria[] {
  const orden = [...eventos].sort((a, b) => b.fecha.localeCompare(a.fecha))
  return orden.filter((e, i) => !orden.slice(0, i).some((o) =>
    o.titulo === e.titulo && Math.abs(Date.parse(o.fecha) - Date.parse(e.fecha)) < MINUTO))
}

export async function historiaDelLead(leadId: string): Promise<EventoHistoria[]> {
  const [actividad, etapas, notas, enviados, pedidosLead] = await Promise.all([
    db.select({ id: activityLog.id, action: activityLog.action, metadata: activityLog.metadata, createdAt: activityLog.createdAt, quien: users.name })
      .from(activityLog)
      .leftJoin(users, eq(users.id, activityLog.userId))
      .where(eq(activityLog.leadId, leadId)).orderBy(desc(activityLog.createdAt)).limit(MAXIMO),
    db.select({ id: pipelineStages.id, name: pipelineStages.name }).from(pipelineStages),
    db.select({ id: messages.id, body: messages.body, sentAt: messages.sentAt, senderType: messages.senderType, quien: users.name })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .leftJoin(users, eq(users.id, messages.senderId))
      .where(and(eq(conversations.leadId, leadId), eq(messages.contentType, 'internal_note'))).orderBy(desc(messages.sentAt)).limit(MAXIMO),
    db.select({ id: mailEnvios.id, nombre: mails.nombre, enviadoAt: mailEnvios.enviadoAt })
      .from(mailEnvios)
      .innerJoin(mails, eq(mails.id, mailEnvios.mailId))
      .where(and(eq(mailEnvios.leadId, leadId), inArray(mailEnvios.estado, [...ESTADOS_SALIDOS]))).orderBy(desc(mailEnvios.enviadoAt)).limit(MAXIMO),
    db.select({ id: pedidos.id, tipo: pedidos.tipo, createdAt: pedidos.createdAt, quien: users.name })
      .from(pedidos)
      .leftJoin(users, eq(users.id, pedidos.vendedorId))
      .where(and(eq(pedidos.leadId, leadId), isNull(pedidos.deletedAt))).orderBy(desc(pedidos.createdAt)).limit(MAXIMO),
  ])

  const idsPersonas = [...new Set(actividad.map((a) => texto((a.metadata ?? {}) as Meta, 'assignedTo')).filter((x): x is string => !!x))]
  const personas = idsPersonas.length > 0
    ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, idsPersonas))
    : []
  const nombres: Nombres = {
    etapas: new Map(etapas.map((e) => [e.id, e.name])),
    personas: new Map(personas.map((p) => [p.id, p.name])),
  }

  return unirHistoria([
    ...actividad.flatMap((a) => eventoDeActividad(a, nombres) ?? []),
    ...notas.map((m): EventoHistoria => ({
      id: m.id, tipo: m.senderType === 'agent' ? 'nota' : 'sistema', titulo: m.body ?? 'Nota', detalle: null, quien: m.quien, fecha: m.sentAt.toISOString(),
    })),
    ...enviados.flatMap((e): EventoHistoria[] => (e.enviadoAt
      ? [{ id: e.id, tipo: 'mail', titulo: `Mail: ${e.nombre}`, detalle: null, quien: null, fecha: e.enviadoAt.toISOString() }]
      : [])),
    ...pedidosLead.map((p): EventoHistoria => ({
      id: p.id, tipo: 'pedido', titulo: p.tipo === 'muestra' ? 'Se cargó la muestra' : 'Se cargó un pedido', detalle: null, quien: p.quien, fecha: p.createdAt.toISOString(),
    })),
  ]).slice(0, MAXIMO)
}

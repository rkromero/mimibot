import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { botConfig, clientes, leads, messages, pedidos } from '@/db/schema'
import { AppError } from '@/lib/errors'
import { formatFechaAR, formatFechaInstanteAR, todayStrAR } from '@/lib/dates'
import type { ConversacionRef } from '@/lib/authz/conversaciones'
import { anthropic, BOT_MODEL, BOT_THINKING } from './client'
import { armarContextoLead } from './bot-context'
import { propuestaEnviadaDelLead } from './bot-post-propuesta'
import { armarSeccionConocimiento, armarSeccionPropuestaEnviada } from './bot-post-propuesta-reglas'
import { armarSeccionDatosFijos } from './bot-reglas'
import {
  armarCharla, instruccionesRespuesta, leerResumen, limpiarRespuesta, MAX_MENSAJES, SYSTEM_RESUMEN,
  type PedidoAsistente, type ResultadoAsistente,
} from './asistente-reglas'

async function datosDeLaPersona(conv: ConversacionRef) {
  const cliente = conv.clienteId
    ? await db.query.clientes.findFirst({ where: eq(clientes.id, conv.clienteId) })
    : null
  const leadId = conv.leadId ?? cliente?.leadId ?? null
  const [lead, propuesta, ultimos] = await Promise.all([
    leadId ? db.query.leads.findFirst({ where: eq(leads.id, leadId), with: { contact: true } }) : null,
    leadId ? propuestaEnviadaDelLead(leadId) : null,
    cliente
      ? db.query.pedidos.findMany({
          where: and(eq(pedidos.clienteId, cliente.id), isNull(pedidos.deletedAt)),
          orderBy: [desc(pedidos.fecha)],
          limit: 3,
          columns: { fecha: true, estado: true, total: true },
        })
      : [],
  ])
  return [
    armarContextoLead({
      contactName: lead?.contact?.name ?? (cliente ? `${cliente.nombre} ${cliente.apellido}` : null),
      empresa: lead?.empresa ?? cliente?.empresa,
      productoInteres: lead?.productInterest,
      localidad: lead?.localidad ?? cliente?.localidad,
      direccion: null,
      notas: lead?.notes,
    }),
    propuesta ? armarSeccionPropuestaEnviada(propuesta) : '',
    ultimos.length > 0
      ? ['## Últimos pedidos', ...ultimos.map((p) => `- ${formatFechaInstanteAR(p.fecha)}: $${Number(p.total).toLocaleString('es-AR')}, ${p.estado.replace(/_/g, ' ')}`)].join('\n')
      : '',
  ].filter(Boolean).join('\n\n')
}

/** Genera el resumen o la respuesta. No guarda ni envía nada. */
export async function ayudarConCharla(
  conv: ConversacionRef,
  vendedor: string | null,
  { accion, indicacion, descartada }: PedidoAsistente,
): Promise<ResultadoAsistente> {
  const esResumen = accion === 'resumen'
  const [ultimos, persona, config] = await Promise.all([
    db.query.messages.findMany({
      where: eq(messages.conversationId, conv.id),
      orderBy: [desc(messages.sentAt)],
      limit: MAX_MENSAJES,
      columns: { senderType: true, contentType: true, body: true, sentAt: true },
    }),
    datosDeLaPersona(conv),
    esResumen ? null : db.query.botConfig.findFirst({ columns: { conocimientoBot: true } }),
  ])
  const charla = armarCharla(ultimos.reverse(), esResumen)
  if (!charla) throw new AppError('Todavía no hay mensajes en esta charla', 400, 'SIN_MENSAJES')

  const system = esResumen
    ? SYSTEM_RESUMEN
    : [instruccionesRespuesta(vendedor, formatFechaAR(todayStrAR())), armarSeccionDatosFijos(), armarSeccionConocimiento(config?.conocimientoBot)]
        .filter(Boolean).join('\n\n')
  const pedido = [
    persona,
    `<charla>\n${charla}\n</charla>`,
    !esResumen && descartada && `Esta versión no sirvió, escribí una distinta:\n<descartada>\n${descartada}\n</descartada>`,
    !esResumen && indicacion && `Lo que el vendedor quiere decir: ${indicacion}`,
    esResumen ? 'Resumí la charla.' : 'Escribí el próximo mensaje.',
  ].filter(Boolean).join('\n\n')

  let texto: string
  try {
    const r = await anthropic.messages.create(
      { model: BOT_MODEL, thinking: BOT_THINKING, max_tokens: 800, system, messages: [{ role: 'user', content: pedido }] },
      { timeout: 45_000, maxRetries: 1 },
    )
    texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
  } catch (err) {
    console.error('[asistente] Claude error:', err)
    throw new AppError('La IA no respondió. Probá de nuevo en un momento.', 502, 'IA_ERROR')
  }

  if (esResumen) {
    const resumen = leerResumen(texto)
    if (resumen) return { resumen }
  } else {
    const respuesta = limpiarRespuesta(texto)
    if (respuesta) return { respuesta }
  }
  throw new AppError('La IA no devolvió nada útil. Probá de nuevo.', 502, 'IA_ERROR')
}

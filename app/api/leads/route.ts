import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { toWhatsappE164 } from '@/lib/whatsapp/phone'
import { db } from '@/db'
import { leads, contacts, pipelineStages, users, conversations, leadTags, tags, messages, activityLog } from '@/db/schema'
import { eq, and, inArray, desc, sql, lt, lte, or, isNull, isNotNull } from 'drizzle-orm'
import { createLeadSchema, leadFiltersSchema } from '@/lib/validations/lead'
import { toApiError } from '@/lib/errors'
import { todayStrAR } from '@/lib/dates'
import { condicionBusquedaLead } from '@/lib/clientes/busqueda'
import { esRolVentas } from '@/lib/authz/roles'
import { montoPropuestaSql } from '@/lib/leads/monto'
import { asegurarConversacionLead } from '@/lib/inbox/conversacion-lead'
import { enviarAperturaLead, type ResultadoApertura } from '@/lib/leads/apertura'

// ─── Cursor helpers ────────────────────────────────────────────────────────────

interface CursorPayload { updatedAt: string; id: string }

function encodeCursor(updatedAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ updatedAt: updatedAt.toISOString(), id })).toString('base64url')
}

function decodeCursor(raw: string): CursorPayload | null {
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString()) as CursorPayload
  } catch {
    return null
  }
}

// ─── Shared lead select shape ─────────────────────────────────────────────────

const leadSelect = {
  lead: leads,
  contact: contacts,
  stage: pipelineStages,
  assignedUser: {
    id: users.id,
    name: users.name,
    avatarColor: users.avatarColor,
  },
  unreadCount: conversations.unreadCount,
  lastMessageBody: messages.body,
  lastMessageType: messages.contentType,
  lastMessageAt: messages.sentAt,
  lastMessageDirection: messages.direction,
}

async function attachTagsAndMessages(
  rows: (typeof leadSelect extends infer S ? Record<keyof S, unknown>[] : never)[],
) {
  // TypeScript-safe version that works with the actual query result
  return rows
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const sp = req.nextUrl.searchParams
    const params = Object.fromEntries(sp)
    const filters = leadFiltersSchema.safeParse(params)
    if (!filters.success) {
      return NextResponse.json({ error: 'Filtros inválidos' }, { status: 400 })
    }

    const { agentId, tagId, source, search, stageId, recordatorio, muestra, canal, arquetipo } = filters.data

    // ── Role scoping ──────────────────────────────────────────────────────────
    let effectiveAgentId: string | undefined = agentId
    let gerenteAgenteIds: string[] | undefined

    if (esRolVentas(session.user.role)) {
      effectiveAgentId = session.user.id
    } else if (session.user.role === 'gerente') {
      const { getSessionContext } = await import('@/lib/territorios/context')
      const ctx = await getSessionContext(session.user)
      gerenteAgenteIds = ctx.agentesVisibles
      if (agentId && ctx.agentesVisibles.includes(agentId)) effectiveAgentId = agentId
    }

    const baseConditions = [isNull(leads.deletedAt)]
    if (gerenteAgenteIds !== undefined) {
      if (gerenteAgenteIds.length === 0) {
        return stageId
          ? NextResponse.json({ data: [], hasMore: false, total: 0, nextCursor: null })
          : NextResponse.json({ data: [] })
      }
      if (effectiveAgentId) {
        baseConditions.push(eq(leads.assignedTo, effectiveAgentId))
      } else {
        baseConditions.push(inArray(leads.assignedTo, gerenteAgenteIds))
      }
    } else if (effectiveAgentId) {
      baseConditions.push(eq(leads.assignedTo, effectiveAgentId))
    }

    if (source) baseConditions.push(eq(leads.source, source))
    if (canal) baseConditions.push(sql`${leads.customFields}->>'canal_origen' = ${canal}`)
    if (arquetipo) baseConditions.push(sql`${leads.customFields}->>'arquetipo' = ${arquetipo}`)

    // Recordatorio de llamada: 'hoy' = de hoy o vencido · 'todos' = con recordatorio
    if (recordatorio) {
      baseConditions.push(isNotNull(leads.recordatorioAt))
      if (recordatorio === 'hoy') baseConditions.push(lte(leads.recordatorioAt, todayStrAR()))
    }

    // Muestra entregada sin avisar al cliente (Mi día / popup → pipeline)
    if (muestra === 'sin_avisar') {
      baseConditions.push(isNotNull(leads.muestraEntregadaAt), isNull(leads.muestraAvisadaAt))
    }

    const porTexto = search ? condicionBusquedaLead(search) : undefined
    if (porTexto) baseConditions.push(porTexto)

    // ── Per-column cursor pagination (when stageId is provided) ───────────────
    if (stageId) {
      const rawLimit = sp.get('limit')
      const colLimit = Math.min(100, Math.max(1, parseInt(rawLimit ?? '20', 10) || 20))
      const rawCursor = sp.get('cursor') ?? null
      const conditions = [...baseConditions, eq(leads.stageId, stageId)]

      // Ganado y Perdido muestran los cerrados, del cierre más nuevo al más viejo.
      // Los cerrados antes de existir won_at / perdido_at usan updated_at.
      const etapa = await db.query.pipelineStages.findFirst({
        where: eq(pipelineStages.id, stageId),
        columns: { isTerminal: true, isWon: true },
      })
      if (!etapa?.isTerminal) conditions.push(eq(leads.isOpen, true))
      const fechaOrden = (
        etapa?.isTerminal
          ? sql`date_trunc('milliseconds', coalesce(${etapa.isWon ? leads.wonAt : leads.perdidoAt}, ${leads.updatedAt}))`
          : sql`${leads.updatedAt}`
      ).mapWith(leads.updatedAt)

      if (tagId) {
        conditions.push(
          sql`EXISTS (SELECT 1 FROM ${leadTags} WHERE ${leadTags.leadId} = ${leads.id} AND ${leadTags.tagId} = ${tagId})`,
        )
      }

      // Count without cursor for accurate total
      const [countRow] = await db
        .select({
          total: sql<number>`count(*)::int`,
          monto: etapa?.isTerminal ? sql<number>`0` : sql<number>`COALESCE(sum(${montoPropuestaSql()}), 0)::float8`,
        })
        .from(leads)
        .innerJoin(contacts, eq(leads.contactId, contacts.id))
        .where(and(...conditions))

      const total = countRow?.total ?? 0

      // Apply cursor
      const conditionsWithCursor = [...conditions]
      if (rawCursor) {
        const cursor = decodeCursor(rawCursor)
        if (cursor) {
          const cursorFecha = new Date(cursor.updatedAt).toISOString()
          conditionsWithCursor.push(
            sql`(${fechaOrden} < ${cursorFecha} OR (${fechaOrden} = ${cursorFecha} AND ${leads.id} < ${cursor.id}::uuid))`,
          )
        }
      }

      const rows = await db
        .select({
          lead: leads,
          fechaOrden,
          montoPropuesta: montoPropuestaSql(),
          contact: contacts,
          stage: pipelineStages,
          assignedUser: {
            id: users.id,
            name: users.name,
            avatarColor: users.avatarColor,
          },
          unreadCount: conversations.unreadCount,
          lastMessageBody: messages.body,
          lastMessageType: messages.contentType,
          lastMessageAt: messages.sentAt,
          lastMessageDirection: messages.direction,
        })
        .from(leads)
        .innerJoin(contacts, eq(leads.contactId, contacts.id))
        .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
        .leftJoin(users, eq(leads.assignedTo, users.id))
        .leftJoin(conversations, eq(conversations.leadId, leads.id))
        // Último mensaje de la conversación: la card muestra su preview y la
        // fecha ("hace 2 h"); sin esto decía "Sin mensajes" aunque hubiera
        // no leídos.
        .leftJoin(
          messages,
          sql`${messages.id} = (
            SELECT id FROM messages
            WHERE conversation_id = ${conversations.id} AND content_type <> 'internal_note'
            ORDER BY sent_at DESC LIMIT 1
          )`,
        )
        .where(and(...conditionsWithCursor))
        .orderBy(desc(fechaOrden), sql`${leads.id} DESC`)
        .limit(colLimit + 1)

      const hasMore = rows.length > colLimit
      const page = rows.slice(0, colLimit)
      const lastRow = page[page.length - 1]
      const nextCursor = hasMore && lastRow
        ? encodeCursor(lastRow.fechaOrden, lastRow.lead.id)
        : null

      // Load tags for these leads
      const leadIds = page.map((r) => r.lead.id)
      const allLeadTags = leadIds.length > 0
        ? await db
            .select({ leadId: leadTags.leadId, tag: tags })
            .from(leadTags)
            .innerJoin(tags, eq(leadTags.tagId, tags.id))
            .where(inArray(leadTags.leadId, leadIds))
        : []

      const tagsByLead = allLeadTags.reduce<Record<string, typeof tags.$inferSelect[]>>(
        (acc, r) => { (acc[r.leadId] ??= []).push(r.tag); return acc },
        {},
      )

      const data = page.map((r) => ({
        ...r.lead,
        montoPropuesta: r.montoPropuesta,
        cierreAt: etapa?.isTerminal ? r.fechaOrden : null,
        contact: r.contact,
        stage: r.stage,
        assignedUser: r.assignedUser,
        tags: tagsByLead[r.lead.id] ?? [],
        unreadCount: r.unreadCount ?? 0,
        lastMessage: r.lastMessageAt
          ? {
              body: r.lastMessageBody,
              contentType: r.lastMessageType,
              sentAt: r.lastMessageAt,
              direction: r.lastMessageDirection,
            }
          : null,
      }))

      return NextResponse.json({ data, hasMore, total, monto: countRow?.monto ?? 0, nextCursor })
    }

    // ── Board / list view: return all matching open leads ───────
    const conditions = [...baseConditions, eq(leads.isOpen, true)]

    const query = db
      .select({
        lead: leads,
        montoPropuesta: montoPropuestaSql(),
        contact: contacts,
        stage: pipelineStages,
        assignedUser: {
          id: users.id,
          name: users.name,
          avatarColor: users.avatarColor,
        },
        unreadCount: conversations.unreadCount,
        lastMessageBody: messages.body,
        lastMessageType: messages.contentType,
        lastMessageAt: messages.sentAt,
        lastMessageDirection: messages.direction,
      })
      .from(leads)
      .innerJoin(contacts, eq(leads.contactId, contacts.id))
      .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
      .leftJoin(users, eq(leads.assignedTo, users.id))
      .leftJoin(conversations, eq(conversations.leadId, leads.id))
      .leftJoin(
        messages,
        sql`${messages.id} = (
          SELECT id FROM messages
          WHERE conversation_id = ${conversations.id} AND content_type <> 'internal_note'
          ORDER BY sent_at DESC LIMIT 1
        )`,
      )
      .where(and(...conditions))
      .orderBy(desc(leads.updatedAt))

    const rows = await query

    let result = rows
    if (tagId) {
      const leadIdsWithTag = await db
        .select({ leadId: leadTags.leadId })
        .from(leadTags)
        .where(eq(leadTags.tagId, tagId))
      const ids = new Set(leadIdsWithTag.map((r) => r.leadId))
      result = rows.filter((r) => ids.has(r.lead.id))
    }

    const leadIds = result.map((r) => r.lead.id)
    const allLeadTags =
      leadIds.length > 0
        ? await db
            .select({ leadId: leadTags.leadId, tag: tags })
            .from(leadTags)
            .innerJoin(tags, eq(leadTags.tagId, tags.id))
            .where(inArray(leadTags.leadId, leadIds))
        : []

    const tagsByLead = allLeadTags.reduce<Record<string, typeof tags.$inferSelect[]>>(
      (acc, r) => { (acc[r.leadId] ??= []).push(r.tag); return acc },
      {},
    )

    const data = result.map((r) => ({
      ...r.lead,
      montoPropuesta: r.montoPropuesta,
      contact: r.contact,
      stage: r.stage,
      assignedUser: r.assignedUser,
      tags: tagsByLead[r.lead.id] ?? [],
      unreadCount: r.unreadCount ?? 0,
      // Por fecha y no por texto: un último mensaje sin cuerpo (imagen, audio)
      // también cuenta, la card muestra "Imagen" / "Audio".
      lastMessage: r.lastMessageAt
        ? {
            body: r.lastMessageBody,
            contentType: r.lastMessageType,
            sentAt: r.lastMessageAt,
            direction: r.lastMessageDirection,
          }
        : null,
    }))

    return NextResponse.json({ data })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const body: unknown = await req.json()
    const parsed = createLeadSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 })
    }

    const input = parsed.data
    // Teléfono en el formato de WhatsApp (+549...) para que los mensajes
    // entrantes caigan en la conversación de este lead.
    const contactPhone = toWhatsappE164(input.contactPhone)

    const assignedTo =
      esRolVentas(session.user.role)
        ? session.user.id
        : (input.assignedTo ?? null)

    let contactId: string

    const existingContact = contactPhone
      ? await db.query.contacts.findFirst({ where: eq(contacts.phone, contactPhone) })
      : null

    if (existingContact) {
      contactId = existingContact.id
      if (existingContact.name !== input.contactName) {
        await db.update(contacts).set({ name: input.contactName, updatedAt: new Date() }).where(eq(contacts.id, contactId))
      }
    } else {
      const [newContact] = await db
        .insert(contacts)
        .values({
          name: input.contactName,
          phone: contactPhone,
          email: input.contactEmail ?? null,
        })
        .returning({ id: contacts.id })
      contactId = newContact!.id
    }

    const stage = await db.query.pipelineStages.findFirst({
      where: eq(pipelineStages.id, input.stageId),
    })
    if (!stage) return NextResponse.json({ error: 'Etapa no encontrada' }, { status: 404 })

    const [lead] = await db
      .insert(leads)
      .values({
        contactId,
        stageId: input.stageId,
        assignedTo,
        source: input.source,
        empresa: input.empresa?.trim() || null,
        budget: input.budget ?? null,
        productInterest: input.productInterest ?? null,
        notes: input.notes ?? null,
        direccion: input.direccion ?? null,
        localidad: input.localidad ?? null,
        isOpen: !stage.isTerminal,
      })
      .returning()

    await db.insert(activityLog).values({
      leadId: lead!.id,
      userId: session.user.id,
      action: 'lead_created',
      metadata: { source: input.source },
    })

    if (input.tags?.length) {
      await db.insert(leadTags).values(
        input.tags.map((tagId) => ({ leadId: lead!.id, tagId })),
      )
    }

    // Conversación lista para escribir; no aparece en el inbox hasta el primer
    // mensaje. Con el tilde del formulario, ese primer mensaje es la plantilla
    // de apertura, a nombre del vendedor asignado o de quien lo creó.
    let apertura: ResultadoApertura | null = null
    if (contactPhone) {
      await asegurarConversacionLead(lead!.id, contactPhone)
      if (input.enviarApertura) {
        apertura = await enviarAperturaLead(lead!.id, { origen: 'manual', remitenteNombre: session.user.name ?? null })
      }
    }

    return NextResponse.json({ data: lead, apertura }, { status: 201 })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { toWhatsappE164 } from '@/lib/whatsapp/phone'
import { db } from '@/db'
import { leads, contacts, pipelineStages, leadTags, activityLog } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { createLeadSchema, leadFiltersSchema } from '@/lib/validations/lead'
import { toApiError } from '@/lib/errors'
import { esRolVentas } from '@/lib/authz/roles'
import { condicionesLeads, paginaDeLeads, totalesPorEtapa } from '@/lib/leads/listado'
import { asegurarConversacionLead } from '@/lib/inbox/conversacion-lead'
import { enviarAperturaLead, type ResultadoApertura } from '@/lib/leads/apertura'

/**
 * GET /api/leads con los filtros del Pipeline:
 * - `totales=1`: cantidad y plata por etapa.
 * - `leadId=`: ese lead si cumple los filtros (para refrescar una sola tarjeta).
 * - `stageId=`: una etapa. Sin nada: todos los abiertos. De a `limit`, con `cursor`.
 */
export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const sp = req.nextUrl.searchParams
    const filters = leadFiltersSchema.safeParse(Object.fromEntries(sp))
    if (!filters.success) return NextResponse.json({ error: 'Filtros inválidos' }, { status: 400 })
    const { stageId, leadId } = filters.data

    const conds = await condicionesLeads(session.user, filters.data)
    if (sp.get('totales') === '1') {
      return NextResponse.json({ data: conds ? await totalesPorEtapa(conds) : {} })
    }
    if (!conds) return NextResponse.json({ data: [], nextCursor: null })

    if (leadId) return NextResponse.json(await paginaDeLeads({ conds, leadId, limite: 1 }))

    const etapa = stageId
      ? await db.query.pipelineStages.findFirst({
          where: eq(pipelineStages.id, stageId),
          columns: { isTerminal: true, isWon: true },
        })
      : null
    if (stageId) conds.push(eq(leads.stageId, stageId))
    const limite = Math.min(100, Math.max(1, parseInt(sp.get('limit') ?? '50', 10) || 50))
    return NextResponse.json(await paginaDeLeads({ conds, etapa, limite, cursor: sp.get('cursor') }))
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

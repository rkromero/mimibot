import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { leads, pipelineStages, activityLog, conversations, pedidos, contacts, clientes } from '@/db/schema'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { updateLeadSchema } from '@/lib/validations/lead'
import { canAccessLead } from '@/lib/authz'
import { toApiError, NotFoundError } from '@/lib/errors'
import { requireAdmin } from '@/lib/authz'
import { deleteLead } from '@/lib/delete/delete.service'
import { validateUuidParam } from '@/lib/api/validate-params'
import { publishCrmEvent } from '@/lib/realtime/broker'
import { convertirLeadACliente, completarClienteVinculadoDesdeLead } from '@/lib/clientes/conversion'
import { moverClienteVinculado } from '@/lib/leads/mover-cliente-vinculado'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    await canAccessLead(session.user, id)

    // Abrir la tarjeta apaga el bubble "Nuevo" del kanban: la primera vista
    // marca visto_at (y el findFirst de abajo ya lo devuelve seteado)
    await db
      .update(leads)
      .set({ vistoAt: new Date() })
      .where(and(eq(leads.id, id), isNull(leads.vistoAt)))

    const lead = await db.query.leads.findFirst({
      where: and(eq(leads.id, id), isNull(leads.deletedAt)),
      with: {
        contact: true,
        stage: true,
        assignedUser: { columns: { id: true, name: true, avatarColor: true } },
        tags: { with: { tag: true } },
        conversation: true,
      },
    })

    if (!lead) throw new NotFoundError('Lead')

    // Pedido de muestra CDA del lead (el más reciente): el panel muestra su
    // estado al lado del botón "Enviar muestra" y, entregado, el aviso al cliente.
    const muestra = await db.query.pedidos.findFirst({
      where: and(eq(pedidos.leadId, id), eq(pedidos.tipo, 'muestra'), isNull(pedidos.deletedAt)),
      orderBy: [desc(pedidos.createdAt)],
      columns: { id: true, estado: true, metodoEntrega: true, expresoNombre: true, entregadoAt: true, remitoFotoUrl: true },
    })
    const muestraPedido = muestra
      ? {
          id: muestra.id,
          estado: muestra.estado,
          metodoEntrega: muestra.metodoEntrega,
          expresoNombre: muestra.expresoNombre,
          entregadoAt: muestra.entregadoAt,
          conFoto: !!muestra.remitoFotoUrl,
        }
      : null

    return NextResponse.json({ data: { ...lead, muestraPedido } })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    await canAccessLead(session.user, id)

    const body: unknown = await req.json()
    const parsed = updateLeadSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 })
    }

    const current = await db.query.leads.findFirst({ where: eq(leads.id, id) })
    if (!current) throw new NotFoundError('Lead')

    const updates: Partial<typeof leads.$inferInsert> = {
      updatedAt: new Date(),
    }

    if (parsed.data.stageId !== undefined) updates.stageId = parsed.data.stageId
    if (parsed.data.empresa !== undefined) updates.empresa = parsed.data.empresa?.trim() || null
    if (parsed.data.assignedTo !== undefined) updates.assignedTo = parsed.data.assignedTo
    if (parsed.data.budget !== undefined) updates.budget = parsed.data.budget
    if (parsed.data.productInterest !== undefined) updates.productInterest = parsed.data.productInterest
    if (parsed.data.notes !== undefined) updates.notes = parsed.data.notes
    if (parsed.data.direccion !== undefined) updates.direccion = parsed.data.direccion
    if (parsed.data.localidad !== undefined) updates.localidad = parsed.data.localidad
    if (parsed.data.provincia !== undefined) updates.provincia = parsed.data.provincia
    if (parsed.data.codigoPostal !== undefined) updates.codigoPostal = parsed.data.codigoPostal
    if (parsed.data.cuit !== undefined) updates.cuit = parsed.data.cuit
    if (parsed.data.botEnabled !== undefined) updates.botEnabled = parsed.data.botEnabled
    if (parsed.data.customFields !== undefined) updates.customFields = parsed.data.customFields

    if (parsed.data.arquetipo !== undefined) {
      // Merge en la base: no pisa el resto de customFields. Lo elegido a mano no lo cambia el sistema.
      updates.customFields = parsed.data.arquetipo === null
        ? sql`${leads.customFields} - 'arquetipo' - 'arquetipoMotivo' - 'arquetipoPor'`
        : sql`(${leads.customFields} - 'arquetipoMotivo') || ${JSON.stringify({ arquetipo: parsed.data.arquetipo, arquetipoPor: 'manual' })}::jsonb`
    }

    // Si cambia de etapa, verificar si es terminal o isWon
    let newStageIsWon = false
    if (parsed.data.stageId && parsed.data.stageId !== current.stageId) {
      const newStage = await db.query.pipelineStages.findFirst({
        where: eq(pipelineStages.id, parsed.data.stageId),
      })
      if (newStage?.isTerminal) updates.isOpen = false
      if (newStage?.isWon) {
        newStageIsWon = true
        updates.wonAt = new Date()
      }
      const esPerdido = !!newStage?.isTerminal && !newStage.isWon
      if (esPerdido) {
        updates.perdidoAt = new Date()
        updates.motivoPerdida = parsed.data.motivoPerdida ?? null
        updates.motivoPerdidaDetalle = parsed.data.motivoPerdidaDetalle ?? null
        updates.botEnabled = false
      } else if (newStage && !newStage.isTerminal && !current.isOpen) {
        // Reabrir un lead cerrado: vuelve a estar abierto y se limpia el cierre
        updates.isOpen = true
        updates.perdidoAt = null
        updates.motivoPerdida = null
        updates.motivoPerdidaDetalle = null
      }

      await db.insert(activityLog).values({
        leadId: id,
        userId: session.user.id,
        action: 'stage_changed',
        metadata: {
          fromStageId: current.stageId,
          toStageId: parsed.data.stageId,
          ...(esPerdido ? { motivoPerdida: parsed.data.motivoPerdida ?? null, detalle: parsed.data.motivoPerdidaDetalle ?? null } : {}),
        },
      })
    }

    if (parsed.data.assignedTo !== undefined && parsed.data.assignedTo !== current.assignedTo) {
      await db.insert(activityLog).values({
        leadId: id,
        userId: session.user.id,
        action: parsed.data.assignedTo ? 'assigned' : 'unassigned',
        metadata: { assignedTo: parsed.data.assignedTo, previousAssignee: current.assignedTo },
      })
    }

    if (parsed.data.botEnabled !== undefined) {
      await db.insert(activityLog).values({
        leadId: id,
        userId: session.user.id,
        action: parsed.data.botEnabled ? 'bot_enabled' : 'bot_disabled',
        metadata: {},
      })
    }

    if (parsed.data.email !== undefined) {
      const email = parsed.data.email
      await db.update(contacts).set({ email, updatedAt: new Date() }).where(eq(contacts.id, current.contactId))
      // La ficha del cliente lo toma solo si no tenía uno propio
      if (email) await db.update(clientes).set({ email }).where(and(eq(clientes.leadId, id), isNull(clientes.email)))
    }

    const [updated] = await db.update(leads).set(updates).where(eq(leads.id, id)).returning()

    // Dirección/CUIT cargados en el lead después de la muestra: que lleguen a
    // la ficha del cliente vinculado (de ahí sale el remito)
    const camposCliente = ['empresa', 'direccion', 'localidad', 'provincia', 'codigoPostal', 'cuit'] as const
    if (camposCliente.some((c) => c in (updates as object))) {
      await completarClienteVinculadoDesdeLead(id)
    }

    if (parsed.data.assignedTo !== undefined && parsed.data.assignedTo !== current.assignedTo) {
      await moverClienteVinculado(db, { leadId: id, anterior: current.assignedTo ?? null, nuevo: parsed.data.assignedTo })
    }

    await publishCrmEvent({
      type: 'lead_updated',
      leadId: id,
      assignedTo: updated!.assignedTo ?? null,
      oldAssigned: current.assignedTo ?? null,
      stageId: updated!.stageId,
      oldStageId: current.stageId,
    })

    // If stage changed to isWon, attempt to convert lead to cliente
    if (newStageIsWon) {
      try {
        await convertirLeadACliente(id, session.user.id, db)
      } catch (conversionErr) {
        console.error('[lead conversion] Error al convertir lead a cliente:', conversionErr)
        // Do not fail the request — conversion is best-effort
      }
    }

    return NextResponse.json({ data: updated })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    requireAdmin(session.user)

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid
    await deleteLead(id, session.user.id)

    return NextResponse.json({ success: true })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

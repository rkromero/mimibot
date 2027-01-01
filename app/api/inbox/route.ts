import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { conversations, leads, contacts, clientes, users } from '@/db/schema'
import { eq, and, desc, or, sql, type SQL } from 'drizzle-orm'
import { toApiError } from '@/lib/errors'
import { getSessionContext } from '@/lib/territorios/context'
import { parsePagination } from '@/lib/api/pagination'
import { esRolVentas } from '@/lib/authz/roles'
import { condicionBusquedaConversacion } from '@/lib/clientes/busqueda'

const esUuid = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)

// CASE expression for the effective owner of a conversation:
// - client conversations → clientes.asignado_a
// - lead conversations   → leads.assigned_to
const effectiveOwner = sql<string | null>`
  CASE WHEN ${conversations.clienteId} IS NOT NULL
       THEN ${clientes.asignadoA}
       ELSE ${leads.assignedTo}
  END`

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const sp = req.nextUrl.searchParams
    const filter = sp.get('filter') ?? 'mine'
    const filterVendedorId = sp.get('vendedorId') ?? null
    const { page, limit } = parsePagination(sp, { page: 1, limit: 50 })

    // Base: pass if it's a cliente conversation (clienteId set) OR no lead OR lead is open.
    // This ensures lead→cliente converted conversations remain visible after the lead closes.
    //
    // Además, solo entran conversaciones con al menos un mensaje real
    // (`lastMessageAt` seteado): la conversación se "abre" en el inbox recién
    // cuando el vendedor le escribe o la persona escribe por WhatsApp. Un lead
    // recién creado (landing, alta manual, import) tiene la fila de
    // conversación pero no aparece acá hasta entonces.
    const baseCondition = sql`(
      ${conversations.lastMessageAt} IS NOT NULL
      AND (
        ${conversations.clienteId} IS NOT NULL
        OR ${leads.id} IS NULL
        OR (${leads.isOpen} = true AND ${leads.deletedAt} IS NULL)
      )
    )`

    const esVentas = esRolVentas(session.user.role)
    const mios = sql`${effectiveOwner} = ${session.user.id}::uuid`
    const ctx = session.user.role === 'gerente' ? await getSessionContext(session.user) : null
    const deIds = (ids: string[]) => (ids.length === 0
      ? sql`false`
      : sql`${effectiveOwner} = ANY(ARRAY[${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)}])`)

    /** Qué conversaciones entran en cada pestaña. Ventas ve siempre solo lo suyo. */
    function condicionPestana(pestana: string): SQL | undefined {
      if (pestana === 'mine' || esVentas) return mios
      if (pestana === 'unassigned') return sql`${effectiveOwner} IS NULL`
      if (ctx) return deIds(filterVendedorId && ctx.agentesVisibles.includes(filterVendedorId) ? [filterVendedorId] : ctx.agentesVisibles)
      return session!.user.role === 'admin' && filterVendedorId ? deIds([filterVendedorId]) : undefined
    }

    // Una conversación puntual (link, notificación, ficha): se muestra aunque no
    // esté entre las cargadas, con el mismo permiso que para abrirla.
    const unaConv = sp.get('conversation')
    const unLead = sp.get('lead')
    const suelta = (unaConv || unLead) && !sp.has('filter')
    if ((unaConv && !esUuid(unaConv)) || (unLead && !esUuid(unLead))) {
      return NextResponse.json({ error: 'Conversación inválida' }, { status: 400 })
    }

    const busqueda = sp.get('search')?.trim().slice(0, 200)
    const condiciones: (SQL | undefined)[] = [
      suelta ? undefined : baseCondition,
      suelta ? (esVentas || ctx ? or(mios, ctx ? sql`${effectiveOwner} IS NULL` : undefined, ctx ? deIds(ctx.agentesVisibles) : undefined) : undefined) : condicionPestana(filter),
      unaConv ? eq(conversations.id, unaConv) : undefined,
      unLead ? eq(conversations.leadId, unLead) : undefined,
      sp.get('sinLeer') === 'true' ? sql`${conversations.unreadCount} > 0` : undefined,
      busqueda ? condicionBusquedaConversacion(busqueda) : undefined,
    ]
    const whereClause = and(...condiciones)

    // Cantidades de las pestañas y de los no leídos, en una sola consulta
    if (sp.get('conteos') === 'true') {
      const cuenta = (cond: SQL | undefined) => sql<number>`(count(*) FILTER (WHERE ${cond ?? sql`true`}))::int`
      const sinLeer = sql`${conversations.unreadCount} > 0`
      const [fila] = await db
        .select({
          mine: cuenta(condicionPestana('mine')),
          unassigned: cuenta(condicionPestana('unassigned')),
          all: cuenta(condicionPestana('all')),
          mineSinLeer: cuenta(and(condicionPestana('mine'), sinLeer)),
          unassignedSinLeer: cuenta(and(condicionPestana('unassigned'), sinLeer)),
          allSinLeer: cuenta(and(condicionPestana('all'), sinLeer)),
        })
        .from(conversations)
        .leftJoin(leads, eq(conversations.leadId, leads.id))
        .leftJoin(clientes, eq(conversations.clienteId, clientes.id))
        .where(baseCondition)
      return NextResponse.json({ data: fila })
    }

    // Total de no leídos para la burbuja del menú. Cuenta TODO lo que el
    // usuario puede ver en su inbox sin importar la pestaña: ventas lo suyo,
    // gerente sus agentes + sin asignar, admin todo (ignora `filter`).
    //
    // `noLeidos=true` devuelve, con el mismo alcance, la lista de
    // conversaciones con mensajes sin leer (campanita de notificaciones).
    const soloNoLeidos = sp.get('soloNoLeidos') === 'true'
    const listaNoLeidos = sp.get('noLeidos') === 'true'
    if (soloNoLeidos || listaNoLeidos) {
      const alcance = esVentas ? [mios] : ctx ? [or(sql`${effectiveOwner} IS NULL`, deIds(ctx.agentesVisibles))] : []
      if (listaNoLeidos) {
        const rows = await db
          .select({
            conversationId: conversations.id,
            leadId: conversations.leadId,
            clienteId: conversations.clienteId,
            nombre: sql<string>`CASE
              WHEN ${leads.id} IS NOT NULL AND ${leads.isOpen} THEN ${contacts.name}
              WHEN ${conversations.clienteId} IS NOT NULL THEN ${clientes.nombre} || ' ' || ${clientes.apellido}
              ELSE ${contacts.name} END`,
            empresa: sql<string | null>`CASE
              WHEN ${leads.id} IS NOT NULL AND ${leads.isOpen} THEN ${leads.empresa}
              WHEN ${conversations.clienteId} IS NOT NULL THEN ${clientes.empresa}
              ELSE ${leads.empresa} END`,
            unreadCount: conversations.unreadCount,
            lastMessageAt: conversations.lastMessageAt,
            lastMessageBody: sql<string | null>`(
              SELECT body FROM messages m
              WHERE m.conversation_id = ${conversations.id}
              ORDER BY sent_at DESC LIMIT 1
            )`,
            lastMessageType: sql<string | null>`(
              SELECT content_type FROM messages m
              WHERE m.conversation_id = ${conversations.id}
              ORDER BY sent_at DESC LIMIT 1
            )`,
            assignedUserColor: users.avatarColor,
          })
          .from(conversations)
          .leftJoin(leads, eq(conversations.leadId, leads.id))
          .leftJoin(contacts, eq(leads.contactId, contacts.id))
          .leftJoin(clientes, eq(conversations.clienteId, clientes.id))
          .leftJoin(users, sql`${users.id} = ${effectiveOwner}`)
          .where(and(baseCondition, sql`${conversations.unreadCount} > 0`, ...alcance))
          .orderBy(desc(conversations.lastMessageAt))
          .limit(limit)
        return NextResponse.json({ data: rows })
      }

      const [row] = await db
        .select({ total: sql<number>`coalesce(sum(${conversations.unreadCount}), 0)::int` })
        .from(conversations)
        .leftJoin(leads, eq(conversations.leadId, leads.id))
        .leftJoin(clientes, eq(conversations.clienteId, clientes.id))
        .where(and(baseCondition, ...alcance))
      return NextResponse.json({ total: row?.total ?? 0 })
    }

    const rows = await db
      .select({
        conversationId: conversations.id,
        // Un lead ABIERTO manda sobre el cliente: el panel de lead tiene el
        // cotizador y la etapa (conversación unificada lead+cliente). Cuando
        // el lead se cierra, vuelve a verse como la conversación del cliente.
        // El ACCESO no cambia: sigue mandando el dueño del cliente (ver
        // effectiveOwner y canAccessConversacion).
        tipo: sql<'cliente' | 'lead'>`CASE
          WHEN ${leads.id} IS NOT NULL AND ${leads.isOpen} THEN 'lead'
          WHEN ${conversations.clienteId} IS NOT NULL THEN 'cliente'
          ELSE 'lead' END`,
        leadId: conversations.leadId,
        clienteId: conversations.clienteId,
        nombre: sql<string>`CASE
          WHEN ${leads.id} IS NOT NULL AND ${leads.isOpen} THEN ${contacts.name}
          WHEN ${conversations.clienteId} IS NOT NULL THEN ${clientes.nombre} || ' ' || ${clientes.apellido}
          ELSE ${contacts.name} END`,
        contactPhone: sql<string>`CASE
          WHEN ${leads.id} IS NOT NULL AND ${leads.isOpen} THEN ${contacts.phone}
          WHEN ${conversations.clienteId} IS NOT NULL THEN ${clientes.telefono}
          ELSE ${contacts.phone} END`,
        empresa: sql<string | null>`CASE
          WHEN ${leads.id} IS NOT NULL AND ${leads.isOpen} THEN ${leads.empresa}
          WHEN ${conversations.clienteId} IS NOT NULL THEN ${clientes.empresa}
          ELSE ${leads.empresa} END`,
        unreadCount: conversations.unreadCount,
        lastMessageAt: conversations.lastMessageAt,
        lastMessageBody: sql<string>`(
          SELECT body FROM messages m
          WHERE m.conversation_id = ${conversations.id}
          ORDER BY sent_at DESC LIMIT 1
        )`,
        lastMessageType: sql<string>`(
          SELECT content_type FROM messages m
          WHERE m.conversation_id = ${conversations.id}
          ORDER BY sent_at DESC LIMIT 1
        )`,
        assignedUserId: effectiveOwner,
        assignedUserName: users.name,
        assignedUserColor: users.avatarColor,
        botEnabled: leads.botEnabled,
        // Recordatorio de llamada del lead (solo mientras el lead está abierto)
        recordatorioAt: sql<string | null>`CASE WHEN ${leads.isOpen} THEN ${leads.recordatorioAt} END`,
        recordatorioNota: sql<string | null>`CASE WHEN ${leads.isOpen} THEN ${leads.recordatorioNota} END`,
      })
      .from(conversations)
      .leftJoin(leads, eq(conversations.leadId, leads.id))
      .leftJoin(contacts, eq(leads.contactId, contacts.id))
      .leftJoin(clientes, eq(conversations.clienteId, clientes.id))
      .leftJoin(
        users,
        sql`${users.id} = CASE WHEN ${conversations.clienteId} IS NOT NULL THEN ${clientes.asignadoA} ELSE ${leads.assignedTo} END`,
      )
      .where(whereClause)
      // Siempre el mensaje más nuevo arriba (sin priorizar no leídos: un chat
      // con no leídos viejos no debe tapar al que acaba de escribir).
      .orderBy(sql`${conversations.lastMessageAt} DESC NULLS LAST`, desc(conversations.id))
      .limit(limit + 1)
      .offset((page - 1) * limit)

    return NextResponse.json({ data: rows.slice(0, limit), page, limit, hayMas: rows.length > limit })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

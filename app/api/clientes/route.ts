import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { clientes, users, territorios, pedidos, movimientosCC } from '@/db/schema'
import { eq, and, isNull, inArray, asc, desc, sql } from 'drizzle-orm'
import { createClienteSchema, createClienteAgentSchema, clienteFiltersSchema, esProvinciaCABA, LOCALIDAD_CABA } from '@/lib/validations/clientes'
import { toApiError } from '@/lib/errors'
import { getSessionContext } from '@/lib/territorios/context'
import { resolverTerritorioPorRol } from '@/lib/territorios/asignacion.service'
import { getTerritorioActivoDeAgente } from '@/lib/territorios/territorios.service'
import { parsePagination } from '@/lib/api/pagination'
import type { Paginated } from '@/lib/types/pagination'
import { geocodeClienteIfNeeded } from '@/lib/geo/geocode.service'
import { condicionBusquedaCliente } from '@/lib/clientes/busqueda'
import { esProspectoSql, tipoClienteSql } from '@/lib/clientes/tipo'
import { esRolVentas, esRolTipoAgent } from '@/lib/authz/roles'

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const ctx = await getSessionContext(session.user)

    if (ctx.role === 'fabrica') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const { page, limit, sortBy, sortDir, search } = parsePagination(
      req.nextUrl.searchParams,
      { sortBy: 'createdAt', sortDir: 'desc' },
    )

    const params = Object.fromEntries(req.nextUrl.searchParams)
    const filters = clienteFiltersSchema.safeParse(params)
    if (!filters.success) {
      return NextResponse.json({ error: 'Filtros inválidos' }, { status: 400 })
    }
    const { asignadoA, territorioId, estadoActividad, tipo } = filters.data

    const conditions: ReturnType<typeof eq>[] = [
      isNull(clientes.deletedAt) as ReturnType<typeof eq>,
    ]

    if (esRolVentas(ctx.role)) {
      conditions.push(eq(clientes.asignadoA, ctx.userId))
    } else if (ctx.role === 'gerente') {
      if (ctx.territoriosGestionados.length === 0) {
        return NextResponse.json<Paginated<unknown>>({ data: [], page: 1, limit, total: 0, totalPages: 0 })
      }
      const scopeTerritorioId = territorioId && ctx.territoriosGestionados.includes(territorioId)
        ? [territorioId]
        : ctx.territoriosGestionados
      conditions.push(
        inArray(clientes.territorioId, scopeTerritorioId) as ReturnType<typeof eq>,
      )
      if (asignadoA && ctx.agentesVisibles.includes(asignadoA)) {
        conditions.push(eq(clientes.asignadoA, asignadoA))
      }
    } else {
      if (asignadoA) conditions.push(eq(clientes.asignadoA, asignadoA))
      if (territorioId) conditions.push(eq(clientes.territorioId, territorioId))
    }

    if (estadoActividad) {
      conditions.push(eq(clientes.estadoActividad, estadoActividad))
    }

    if (tipo) {
      conditions.push((tipo === 'prospecto' ? esProspectoSql() : sql`NOT ${esProspectoSql()}`) as ReturnType<typeof eq>)
    }

    if (search) {
      const condicion = condicionBusquedaCliente(search)
      if (condicion) conditions.push(condicion as ReturnType<typeof eq>)
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(clientes)
      .where(whereClause)

    const total = countRow?.total ?? 0
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit)

    // Subconsultas reutilizadas en SELECT y ORDER BY (permiten ordenar por columnas calculadas).
    const cantidadPedidosSql = sql<number>`(
      select count(*)::int from ${pedidos}
      where ${pedidos.clienteId} = ${clientes.id}
        and ${pedidos.deletedAt} is null
    )`
    // Balance de cuenta corriente desde la perspectiva del cliente:
    // crédito - débito → >0 a favor, 0 saldado, <0 debe.
    const balanceSql = sql<number>`(
      select coalesce(sum(
        case when ${movimientosCC.tipo} = 'credito'
          then ${movimientosCC.monto}::numeric
          else -${movimientosCC.monto}::numeric
        end
      ), 0)::float8
      from ${movimientosCC}
      where ${movimientosCC.clienteId} = ${clientes.id}
        and ${movimientosCC.deletedAt} is null
    )`

    const sortCol = (() => {
      switch (sortBy) {
        case 'nombre': return clientes.nombre
        case 'apellido': return clientes.apellido
        case 'email': return clientes.email
        case 'cantidadPedidos': return cantidadPedidosSql
        case 'balance': return balanceSql
        default: return clientes.createdAt
      }
    })()
    const orderFn = sortDir === 'asc' ? asc : desc

    const rows = await db
      .select({
        cliente: clientes,
        tipo: tipoClienteSql(),
        asignadoAUser: {
          id: users.id,
          name: users.name,
          avatarColor: users.avatarColor,
        },
        territorio: {
          id: territorios.id,
          nombre: territorios.nombre,
        },
        cantidadPedidos: cantidadPedidosSql,
        balance: balanceSql,
      })
      .from(clientes)
      .leftJoin(users, eq(clientes.asignadoA, users.id))
      .leftJoin(territorios, eq(clientes.territorioId, territorios.id))
      .where(whereClause)
      .orderBy(orderFn(sortCol))
      .limit(limit)
      .offset((page - 1) * limit)

    const data = rows.map((r) => ({
      ...r.cliente,
      tipo: r.tipo,
      asignadoNombre: r.asignadoAUser?.id ? r.asignadoAUser.name : null,
      asignadoColor: r.asignadoAUser?.id ? r.asignadoAUser.avatarColor : null,
      territorioNombre: r.territorio?.id ? r.territorio.nombre : null,
      cantidadPedidos: r.cantidadPedidos ?? 0,
      balance: r.balance ?? 0,
    }))

    return NextResponse.json({ data, page, limit, total, totalPages })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const ctx = await getSessionContext(session.user)

    if (ctx.role === 'fabrica') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const body: unknown = await req.json()
    const schema = esRolTipoAgent(ctx.role) ? createClienteAgentSchema : createClienteSchema
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]
      const field = firstIssue?.path[0] as string | undefined
      const message = firstIssue?.message ?? 'Datos inválidos'
      return NextResponse.json({ error: message, field }, { status: 400 })
    }

    const input = parsed.data

    // CABA: el barrio es obligatorio; si no vino localidad, se normaliza a la ciudad.
    if (esProvinciaCABA(input.provincia) && !input.barrio) {
      return NextResponse.json(
        { error: 'El barrio es obligatorio para clientes de CABA', field: 'barrio' },
        { status: 400 },
      )
    }

    // CUIT único global entre clientes activos (null no colisiona). El schema
    // ya normalizó: trim, vacío → null.
    if (input.cuit) {
      const existente = await db.query.clientes.findFirst({
        where: and(eq(clientes.cuit, input.cuit), isNull(clientes.deletedAt)),
        columns: { id: true, nombre: true, apellido: true },
      })
      if (existente) {
        return NextResponse.json(
          {
            error: 'Ya existe un cliente con ese CUIT',
            clienteExistente: { id: existente.id, nombre: `${existente.nombre} ${existente.apellido}`.trim() },
          },
          { status: 409 },
        )
      }
    }

    const resolved = await resolverTerritorioPorRol(ctx, input.territorioId)
    let territorioId = resolved.territorioId
    const agenteId = resolved.agenteId

    // C: si el admin asigna un agente pero no especifica territorio,
    // heredar el territorio activo del agente automáticamente.
    if (ctx.role === 'admin' && input.asignadoA && !input.territorioId && !territorioId) {
      const agenteTerr = await getTerritorioActivoDeAgente(input.asignadoA)
      if (agenteTerr) territorioId = agenteTerr.territorioId
    }

    let asignadoA: string | null = null
    if (esRolVentas(ctx.role)) {
      asignadoA = ctx.userId
    } else if (ctx.role === 'admin' && input.asignadoA) {
      const assignee = await db.query.users.findFirst({
        where: eq(users.id, input.asignadoA),
        columns: { id: true, role: true, isActive: true },
      })
      if (!assignee || !assignee.isActive) {
        return NextResponse.json({ error: 'Usuario no encontrado o inactivo' }, { status: 400 })
      }
      if (!esRolVentas(assignee.role)) {
        return NextResponse.json({ error: 'Solo se puede asignar a un agente o vendedor' }, { status: 400 })
      }
      asignadoA = input.asignadoA
    } else if (agenteId) {
      asignadoA = agenteId
    }

    const [cliente] = await db
      .insert(clientes)
      .values({
        nombre: input.nombre,
        apellido: input.apellido,
        empresa: input.empresa?.trim() || null,
        email: input.email ?? null,
        telefono: input.telefono ?? null,
        direccion: input.direccion ?? null,
        localidad: input.localidad?.trim()
          || (esProvinciaCABA(input.provincia) ? LOCALIDAD_CABA : null),
        provincia: input.provincia ?? null,
        codigoPostal: input.codigoPostal ?? null,
        barrio: input.barrio ?? null,
        cuit: input.cuit ?? null,
        origen: 'manual',
        territorioId,
        asignadoA,
        creadoPor: session.user.id,
      })
      .returning()

    if (input.direccion) {
      void geocodeClienteIfNeeded(cliente!.id).catch((e: unknown) =>
        console.error('[geocode] error POST cliente:', e instanceof Error ? e.message : e),
      )
    }

    return NextResponse.json({ data: cliente }, { status: 201 })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { pedidos, clientes, users } from '@/db/schema'
import { eq, and, inArray, isNull, asc, desc, sql, ilike, or } from 'drizzle-orm'
import { createPedidoSchema } from '@/lib/validations/pedidos'
import { crearPedidoConItems } from '@/lib/pedidos/service'
import { notificarPedidoCreado } from '@/lib/whatsapp/notificaciones'
import { toApiError, AuthzError, NotFoundError } from '@/lib/errors'
import { getSessionContext } from '@/lib/territorios/context'
import { parsePagination } from '@/lib/api/pagination'
import { esRolVentas, tieneFlujoMetodoEntrega } from '@/lib/authz/roles'
import { resolverEntrega, type ExpresoGuardado } from '@/lib/pedidos/metodo-entrega'
import { assertPuedeCargarProductos } from '@/lib/authz/marcas'
import { pedidoLlevaEnvase } from '@/lib/pedidos/envase'

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const ctx = await getSessionContext(session.user)

    const { page, limit, sortBy, sortDir } = parsePagination(
      req.nextUrl.searchParams,
      { sortBy: 'fecha', sortDir: 'desc' },
    )

    const searchParams = req.nextUrl.searchParams
    const clienteId = searchParams.get('clienteId') ?? undefined
    const estado = searchParams.get('estado') ?? undefined
    const estadoPago = searchParams.get('estadoPago') ?? undefined
    const filterVendedorId = searchParams.get('vendedorId') ?? undefined
    const search = searchParams.get('search')?.trim()

    const conditions: ReturnType<typeof eq>[] = [
      isNull(pedidos.deletedAt) as ReturnType<typeof eq>,
      isNull(clientes.deletedAt) as ReturnType<typeof eq>,
    ]

    if (ctx.role === 'fabrica') {
      // Global scope: no territory or vendor filtering
    } else if (esRolVentas(ctx.role)) {
      conditions.push(eq(clientes.asignadoA, ctx.userId))
    } else if (ctx.role === 'gerente') {
      if (ctx.territoriosGestionados.length === 0) {
        return NextResponse.json({ data: [], page: 1, limit, total: 0, totalPages: 0 })
      }
      conditions.push(
        inArray(clientes.territorioId, ctx.territoriosGestionados) as ReturnType<typeof eq>,
      )
      if (filterVendedorId && ctx.agentesVisibles.includes(filterVendedorId)) {
        conditions.push(eq(clientes.asignadoA, filterVendedorId) as ReturnType<typeof eq>)
      }
    } else if (ctx.role === 'admin' && filterVendedorId) {
      // Filtra por el vendedor del pedido (la columna "Vendedor" visible en el listado)
      conditions.push(eq(pedidos.vendedorId, filterVendedorId) as ReturnType<typeof eq>)
    }

    if (clienteId) conditions.push(eq(pedidos.clienteId, clienteId))
    if (estado) conditions.push(eq(pedidos.estado, estado as typeof pedidos.$inferSelect['estado']))
    if (estadoPago) conditions.push(eq(pedidos.estadoPago, estadoPago as typeof pedidos.$inferSelect['estadoPago']))

    // Búsqueda por nombre, CUIT o dirección del cliente (tolera CUIT con o sin guiones)
    if (search) {
      const like = `%${search}%`
      const orParts = [
        ilike(clientes.nombre, like),
        ilike(clientes.apellido, like),
        ilike(clientes.empresa, like),
        ilike(sql`${clientes.nombre} || ' ' || ${clientes.apellido}`, like),
        ilike(clientes.cuit, like),
        ilike(clientes.direccion, like),
        ilike(clientes.localidad, like),
      ]
      const digits = search.replace(/\D/g, '')
      if (digits.length >= 3) {
        orParts.push(
          ilike(sql`regexp_replace(coalesce(${clientes.cuit}, ''), '[^0-9]', '', 'g')`, `%${digits}%`),
        )
      }
      conditions.push(or(...orParts) as ReturnType<typeof eq>)
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(pedidos)
      .innerJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .innerJoin(users, eq(pedidos.vendedorId, users.id))
      .where(whereClause)

    const total = countRow?.total ?? 0
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit)

    const sortCol = (() => {
      switch (sortBy) {
        case 'total': return pedidos.total
        case 'estado': return pedidos.estado
        case 'createdAt': return pedidos.createdAt
        default: return pedidos.fecha
      }
    })()
    const orderFn = sortDir === 'asc' ? asc : desc

    const rows = await db
      .select({
        pedido: pedidos,
        cliente: {
          id: clientes.id,
          nombre: clientes.nombre,
          apellido: clientes.apellido,
          empresa: clientes.empresa,
        },
        vendedor: {
          id: users.id,
          name: users.name,
          avatarColor: users.avatarColor,
        },
      })
      .from(pedidos)
      .innerJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .innerJoin(users, eq(pedidos.vendedorId, users.id))
      .where(whereClause)
      .orderBy(orderFn(sortCol))
      .limit(limit)
      .offset((page - 1) * limit)

    const data = rows.map((r) => ({
      ...r.pedido,
      clienteNombre: r.cliente.nombre,
      clienteApellido: r.cliente.apellido,
      clienteEmpresa: r.cliente.empresa,
      vendedorNombre: r.vendedor.name ?? null,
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
      throw new AuthzError('El rol fábrica no puede crear pedidos')
    }

    const body: unknown = await req.json()
    const parsed = createPedidoSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
    }

    const input = parsed.data

    // Cada producto debe pertenecer a una marca habilitada para el usuario.
    await assertPuedeCargarProductos(session.user, input.items.map((i) => i.productoId))

    // Envase (cristal / negro): solo para pedidos con productos CDA; las demás
    // marcas llevan su propio packaging y no guardan envase.
    const llevaEnvase = await pedidoLlevaEnvase(input.items.map((i) => i.productoId))
    if (llevaEnvase && !input.envase) {
      return NextResponse.json({ error: 'Elegí el envase del pedido: cristal o negro' }, { status: 400 })
    }
    const envase = llevaEnvase ? input.envase! : null

    let vendedorId: string = session.user.id
    let creadoPor: string | null = null
    let territorioIdImputado: string | null = null
    // Expreso guardado en la ficha del cliente (para "despachar por el mismo")
    let fichaExpreso: ExpresoGuardado = null

    const columnasCliente = { id: true, territorioId: true, expresoNombre: true, expresoDireccion: true } as const
    const fichaDe = (c: { expresoNombre: string | null; expresoDireccion: string | null }): ExpresoGuardado =>
      c.expresoNombre ? { nombre: c.expresoNombre, direccion: c.expresoDireccion ?? null } : null

    if (esRolVentas(ctx.role)) {
      const cliente = await db.query.clientes.findFirst({
        where: and(
          eq(clientes.id, input.clienteId),
          eq(clientes.asignadoA, session.user.id),
          isNull(clientes.deletedAt),
        ),
        columns: columnasCliente,
      })
      if (!cliente) throw new AuthzError('Solo podés crear pedidos para tus propios clientes')
      territorioIdImputado = cliente.territorioId ?? null
      fichaExpreso = fichaDe(cliente)

    } else if (ctx.role === 'gerente') {
      if (!input.vendedorId) {
        throw new AuthzError('El gerente debe indicar el agente (vendedorId) al cargar un pedido')
      }
      if (!ctx.agentesVisibles.includes(input.vendedorId)) {
        throw new AuthzError('Ese agente no pertenece a tus territorios')
      }

      const cliente = await db.query.clientes.findFirst({
        where: and(
          eq(clientes.id, input.clienteId),
          inArray(clientes.territorioId, ctx.territoriosGestionados),
          isNull(clientes.deletedAt),
        ),
        columns: columnasCliente,
      })
      if (!cliente) throw new AuthzError('Ese cliente no pertenece a tus territorios')

      vendedorId = input.vendedorId
      creadoPor = session.user.id
      territorioIdImputado = cliente.territorioId ?? null
      fichaExpreso = fichaDe(cliente)

    } else {
      const cliente = await db.query.clientes.findFirst({
        where: and(eq(clientes.id, input.clienteId), isNull(clientes.deletedAt)),
        columns: columnasCliente,
      })
      if (!cliente) throw new NotFoundError('Cliente')

      if (input.vendedorId) vendedorId = input.vendedorId
      territorioIdImputado = cliente.territorioId ?? null
      fichaExpreso = fichaDe(cliente)
    }

    // Método de entrega (retiro / expreso): agentes, admin y gerente. 'vendedor'
    // queda congelado y sus pedidos ignoran estos campos.
    const entrega = tieneFlujoMetodoEntrega(ctx.role)
      ? resolverEntrega(input, fichaExpreso)
      : resolverEntrega({}, null)
    if (entrega.actualizarFichaCliente) {
      // Nuevo expreso: pisar el guardado en la ficha del cliente
      await db.update(clientes)
        .set({
          expresoNombre: entrega.expresoNombre,
          expresoDireccion: entrega.expresoDireccion,
          updatedAt: new Date(),
        })
        .where(eq(clientes.id, input.clienteId))
    }

    // Todo pedido nace en 'pendiente_aprobacion', lo cargue quien lo cargue:
    // la aprobación (aunque la haga el mismo admin) es el paso que crea los
    // movimientos de cuenta corriente y stock, y deja rastro de quién aprobó.
    const crearComoPendienteAprobacion = true

    const pedido = await crearPedidoConItems(
      input.clienteId,
      vendedorId,
      input.fecha ?? null,
      input.observaciones ?? null,
      input.items,
      db,
      {
        creadoPor,
        territorioIdImputado,
        registradoPor: session.user.id,
        crearComoPendienteAprobacion,
        metodoEntrega: entrega.metodoEntrega,
        expresoNombre: entrega.expresoNombre,
        expresoDireccion: entrega.expresoDireccion,
        esReparto: ctx.role === 'vendedor',
        envase,
        descuento: input.descuento ?? 0,
        costoEnvio: input.costoEnvio ?? 0,
      },
    )

    // El cliente recuerda el envase: el próximo pedido CDA lo trae preseleccionado
    if (envase) {
      await db.update(clientes).set({ envase, updatedAt: new Date() }).where(eq(clientes.id, input.clienteId))
    }

    // Fire-and-forget: WhatsApp confirmation (best-effort, never blocks creation)
    void notificarPedidoCreado(input.clienteId, pedido.id, pedido.total)

    return NextResponse.json({ data: pedido }, { status: 201 })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import {
  leads, pipelineStages, actividadesCliente, pedidos, clientes, metas,
} from '@/db/schema'
import { eq, and, isNull, isNotNull, sql, desc, gte, lt, lte, inArray } from 'drizzle-orm'
import { esRolVentas } from '@/lib/authz/roles'
import { todayStrAR } from '@/lib/dates'
import { TITULO_RECOMPRA } from '@/lib/clientes/recompra'

export async function GET() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const userId = session.user.id
    const now = new Date()

    // Non-agents get a zeroed response (they have their own dashboards)
    if (!esRolVentas(session.user.role)) {
      return NextResponse.json({
        data: {
          nombre: session.user.name?.split(' ')[0] ?? 'usuario',
          meta: null,
          paraHoy: { leadsInactivos: 0, visitasHoy: 0, cobranzasVencidas: 0, pedidosPorEntregar: 0, recordatoriosHoy: 0, muestrasSinAvisar: 0 },
          ultimosMovimientos: [],
        },
      })
    }

    const firstName = session.user.name?.split(' ')[0] ?? 'vendedor'

    // All queries run in parallel — no sequential dependencies
    const mesStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const mesEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1)

    const [
      metaResult,
      pedidosMesResult,
      leadsResult,
      visitasResult,
      cobranzasResult,
      porEntregarResult,
      recordatoriosResult,
      muestrasResult,
      ultimosPedidos,
      reponerResult,
    ] = await Promise.all([
      // ── Meta del mes ──────────────────────────────────────────────────────────
      db.select({ pedidosObjetivo: metas.pedidosObjetivo })
        .from(metas)
        .where(and(eq(metas.vendedorId, userId), eq(metas.periodoAnio, now.getFullYear()), eq(metas.periodoMes, now.getMonth() + 1)))
        .limit(1),

      // ── Conteo pedidos del mes (used only if meta exists) ────────────────────
      db.select({ total: sql<number>`count(*)::int` })
        .from(pedidos)
        .where(and(eq(pedidos.vendedorId, userId), isNull(pedidos.deletedAt), gte(pedidos.fecha, mesStart), lt(pedidos.fecha, mesEnd))),

      // ── Leads inactivos (non-terminal stage, no contact in 24h) ──────────────
      db.select({ total: sql<number>`count(*)::int` })
        .from(leads)
        .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
        .where(and(eq(leads.assignedTo, userId), eq(leads.isOpen, true), isNull(leads.deletedAt), eq(pipelineStages.isTerminal, false), sql`(${leads.lastContactedAt} IS NULL OR ${leads.lastContactedAt} < NOW() - INTERVAL '24 hours')`)),

      // ── Visitas programadas para hoy ──────────────────────────────────────────
      db.select({ total: sql<number>`count(*)::int` })
        .from(actividadesCliente)
        .where(and(eq(actividadesCliente.asignadoA, userId), eq(actividadesCliente.tipo, 'visita'), eq(actividadesCliente.estado, 'pendiente'), sql`DATE(${actividadesCliente.fechaProgramada}) = CURRENT_DATE`)),

      // ── Cobranzas vencidas (impago/parcial hace más de 30 días) ──────────────
      db.select({ total: sql<number>`count(*)::int` })
        .from(pedidos)
        .where(and(eq(pedidos.vendedorId, userId), isNull(pedidos.deletedAt), sql`${pedidos.estadoPago} IN ('impago', 'parcial')`, sql`${pedidos.fecha} < NOW() - INTERVAL '30 days'`)),

      // ── Pedidos confirmados pendientes de entrega ─────────────────────────────
      db.select({ total: sql<number>`count(*)::int` })
        .from(pedidos)
        .where(and(eq(pedidos.vendedorId, userId), eq(pedidos.estado, 'confirmado'), isNull(pedidos.deletedAt))),

      // ── Recordatorios de llamada para hoy (de hoy + vencidos) ────────────────
      db.select({ total: sql<number>`count(*)::int` })
        .from(leads)
        .where(and(eq(leads.assignedTo, userId), eq(leads.isOpen, true), isNull(leads.deletedAt), isNotNull(leads.recordatorioAt), lte(leads.recordatorioAt, todayStrAR()))),

      // ── Muestras entregadas sin avisar al cliente (ver lib/leads/muestra-aviso.ts) ──
      db.select({ total: sql<number>`count(*)::int` })
        .from(leads)
        .where(and(eq(leads.assignedTo, userId), isNull(leads.deletedAt), isNotNull(leads.muestraEntregadaAt), isNull(leads.muestraAvisadaAt))),

      // ── Últimos 5 pedidos ─────────────────────────────────────────────────────
      db.select({ id: pedidos.id, estado: pedidos.estado, total: pedidos.total, createdAt: pedidos.createdAt, clienteNombre: clientes.nombre, clienteApellido: clientes.apellido, clienteEmpresa: clientes.empresa })
        .from(pedidos)
        .innerJoin(clientes, eq(pedidos.clienteId, clientes.id))
        .where(and(eq(pedidos.vendedorId, userId), isNull(pedidos.deletedAt)))
        .orderBy(desc(pedidos.createdAt))
        .limit(5),

      // ── Clientes a los que les toca reponer (lib/clientes/recompra.engine.ts) ──
      db.select({ total: sql<number>`count(*)::int` })
        .from(actividadesCliente)
        .where(and(eq(actividadesCliente.asignadoA, userId), eq(actividadesCliente.titulo, TITULO_RECOMPRA), eq(actividadesCliente.estado, 'pendiente'))),
    ])

    const [metaRow] = metaResult
    const pedidosAlcanzados = metaRow ? (pedidosMesResult[0]?.total ?? 0) : 0
    const [leadsInactivosRow] = leadsResult
    const [visitasHoyRow] = visitasResult
    const [cobranzasRow] = cobranzasResult
    const [porEntregarRow] = porEntregarResult
    const [recordatoriosRow] = recordatoriosResult
    const [muestrasRow] = muestrasResult
    const [reponerRow] = reponerResult

    const ultimosMovimientos = ultimosPedidos.map((p) => ({
      tipo: 'pedido',
      descripcion: `Pedido ${p.estado}`,
      creadoEn: p.createdAt?.toISOString() ?? new Date().toISOString(),
      clienteNombre: `${p.clienteNombre} ${p.clienteApellido}`.trim(),
    }))

    return NextResponse.json({
      data: {
        nombre: firstName,
        meta: metaRow
          ? { pedidosAlcanzados, pedidosObjetivo: metaRow.pedidosObjetivo }
          : null,
        paraHoy: {
          leadsInactivos: leadsInactivosRow?.total ?? 0,
          visitasHoy: visitasHoyRow?.total ?? 0,
          cobranzasVencidas: cobranzasRow?.total ?? 0,
          pedidosPorEntregar: porEntregarRow?.total ?? 0,
          recordatoriosHoy: recordatoriosRow?.total ?? 0,
          muestrasSinAvisar: muestrasRow?.total ?? 0,
          paraReponer: reponerRow?.total ?? 0,
        },
        ultimosMovimientos,
      },
    })
  } catch (err) {
    console.error('[dashboard/hoy]', err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

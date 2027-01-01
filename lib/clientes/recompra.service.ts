import { and, eq, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { Session } from 'next-auth'
import { db } from '@/db'
import { clientes, leads, pedidos, users } from '@/db/schema'
import { addDaysStrAR, fechaISO_AR, todayStrAR } from '@/lib/dates'
import { nombrePrincipal } from './nombre'
import { esPedidoMuestraSql } from './tipo'
import { calcularRecompra, type AvisoRecompra } from './recompra'

const ROLES = new Set(['admin', 'gerente', 'agent', 'vendedor', 'rtv'])

/**
 * Clientes a los que les toca volver a pedir: primero los que están justo en fecha.
 * Cada uno ve los suyos; el admin, además, los que no tienen a nadie que los
 * reciba (sin vendedor, o con el usuario desactivado).
 */
export async function listarRecompras(user: Session['user']): Promise<AvisoRecompra[]> {
  if (!ROLES.has(user.role)) return []
  const hoy = todayStrAR()
  const sinVendedor = sql<boolean>`(${clientes.asignadoA} IS NULL OR ${users.isActive} IS NOT TRUE)`

  const filas = await db
    .select({
      clienteId: clientes.id,
      nombre: clientes.nombre,
      apellido: clientes.apellido,
      empresa: clientes.empresa,
      telefono: clientes.telefono,
      leadId: clientes.leadId,
      leadAsignado: leads.assignedTo,
      sinVendedor,
      fecha: pedidos.fecha,
    })
    .from(pedidos)
    .innerJoin(clientes, eq(clientes.id, pedidos.clienteId))
    .leftJoin(users, eq(users.id, clientes.asignadoA))
    .leftJoin(leads, and(eq(leads.id, clientes.leadId), isNull(leads.deletedAt)))
    .where(and(
      isNull(clientes.deletedAt),
      isNull(pedidos.deletedAt),
      ne(pedidos.estado, 'cancelado'),
      sql`NOT ${esPedidoMuestraSql()}`,
      or(isNull(clientes.recompraPospuestaHasta), lte(clientes.recompraPospuestaHasta, hoy)),
      user.role === 'admin' ? or(eq(clientes.asignadoA, user.id), sinVendedor) : eq(clientes.asignadoA, user.id),
    ))

  const porCliente = new Map<string, typeof filas>()
  for (const f of filas) porCliente.set(f.clienteId, [...(porCliente.get(f.clienteId) ?? []), f])

  const avisos: AvisoRecompra[] = []
  for (const compras of porCliente.values()) {
    const recompra = calcularRecompra(compras.map((c) => fechaISO_AR(c.fecha)), hoy)
    if (!recompra) continue
    const c = compras[0]!
    avisos.push({
      ...recompra,
      clienteId: c.clienteId,
      nombre: nombrePrincipal(c),
      telefono: c.telefono,
      // Misma regla que canAccessLead: si no, el panel abriría con un error
      leadId: user.role === 'admin' || c.leadAsignado === user.id ? c.leadId : null,
      sinVendedor: c.sinVendedor,
    })
  }
  return avisos.sort((a, b) => a.atraso - b.atraso)
}

/** "Avisarme más adelante": el cliente sale de la lista por esa cantidad de días. */
export async function posponerRecompra(clienteId: string, dias: number): Promise<string> {
  const hasta = addDaysStrAR(dias)
  await db.update(clientes).set({ recompraPospuestaHasta: hasta }).where(eq(clientes.id, clienteId))
  return hasta
}

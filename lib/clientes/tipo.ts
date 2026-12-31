/**
 * Tipo de cliente: 'prospecto' o 'cliente'. No se guarda: sale de los pedidos,
 * así cambia solo al cargar, cancelar o borrar uno.
 *
 * - Prospecto: solo tiene muestras.
 * - Cliente: el resto. Con el primer pedido de venta no cancelado deja de ser
 *   prospecto.
 *
 * Cuenta como muestra el pedido con tipo 'muestra' (cargado desde el lead) y
 * también el cargado a mano cuyos productos son todos "Muestra…".
 */
import { sql, type SQL } from 'drizzle-orm'
import { clientes, pedidos } from '@/db/schema'

export type TipoCliente = 'prospecto' | 'cliente'

/** Condición sobre `pedidos`: el pedido es una muestra. */
export const esPedidoMuestraSql = (): SQL => sql`(
  ${pedidos.tipo} = 'muestra' OR (
    EXISTS (SELECT 1 FROM pedido_items pi WHERE pi.pedido_id = ${pedidos.id})
    AND NOT EXISTS (
      SELECT 1 FROM pedido_items pi JOIN productos pr ON pr.id = pi.producto_id
      WHERE pi.pedido_id = ${pedidos.id} AND pr.nombre NOT ILIKE 'muestra%'
    )
  )
)`

/** Condición sobre `clientes`: solo tiene muestras. */
export const esProspectoSql = (): SQL => sql`(
  EXISTS (
    SELECT 1 FROM ${pedidos}
    WHERE ${pedidos.clienteId} = ${clientes.id} AND ${pedidos.deletedAt} IS NULL AND ${esPedidoMuestraSql()}
  )
  AND NOT EXISTS (
    SELECT 1 FROM ${pedidos}
    WHERE ${pedidos.clienteId} = ${clientes.id} AND ${pedidos.deletedAt} IS NULL
      AND ${pedidos.estado} <> 'cancelado' AND NOT ${esPedidoMuestraSql()}
  )
)`

export const tipoClienteSql = (): SQL<TipoCliente> =>
  sql<TipoCliente>`CASE WHEN ${esProspectoSql()} THEN 'prospecto' ELSE 'cliente' END`

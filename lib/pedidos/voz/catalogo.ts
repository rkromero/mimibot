import { and, asc, eq, isNull, or, sql, type SQL } from 'drizzle-orm'
import type { Session } from 'next-auth'
import { db } from '@/db'
import { clientes, marcas, productos } from '@/db/schema'
import { marcaVisibleFilter } from '@/lib/authz/marcas'
import { esRolVentas } from '@/lib/authz/roles'
import { nombreCompleto } from '@/lib/clientes/nombre'
import { terminosCliente } from './reglas'
import type { ClienteRef, ProductoCatalogo } from './tipos'

type SessionUser = Session['user']

/** Productos activos de las marcas que el usuario puede cargar en pedidos. */
export async function cargarCatalogo(user: SessionUser): Promise<ProductoCatalogo[]> {
  const filtroMarca = await marcaVisibleFilter(user)
  const rows = await db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      marca: marcas.nombre,
      pesoG: productos.pesoG,
      unidadVenta: productos.unidadVenta,
      precio: productos.precio,
    })
    .from(productos)
    .innerJoin(marcas, eq(marcas.id, productos.marcaId))
    .where(and(eq(productos.activo, true), isNull(productos.deletedAt), filtroMarca))
    .orderBy(asc(marcas.nombre), asc(productos.nombre))

  return rows.map((r) => ({ ...r, precio: Number(r.precio) }))
}

/** Mismas reglas que al crear el pedido: ventas solo ve su cartera. */
function alcanceClientes(user: SessionUser): SQL | undefined {
  const base = isNull(clientes.deletedAt)
  return esRolVentas(user.role) ? and(base, eq(clientes.asignadoA, user.id)) : base
}

// Texto buscable del cliente, en minúsculas y sin acentos comunes
const textoCliente = sql`translate(lower(coalesce(${clientes.nombre}, '') || ' ' || coalesce(${clientes.apellido}, '') || ' ' || coalesce(${clientes.empresa}, '')), 'áéíóúüñ', 'aeiouun')`

function aRef(c: { id: string; nombre: string; apellido: string; empresa: string | null }): ClienteRef {
  return { id: c.id, nombre: nombreCompleto(c) }
}

/**
 * Busca clientes por lo dictado ("al cliente test"). Primero exige que estén
 * todos los términos; si no hay ninguno así, acepta cualquiera de ellos.
 */
export async function buscarClientes(user: SessionUser, texto: string): Promise<ClienteRef[]> {
  const terminos = terminosCliente(texto).map((t) => t.replace(/ñ/g, 'n'))
  if (terminos.length === 0) return []

  const cols = { id: clientes.id, nombre: clientes.nombre, apellido: clientes.apellido, empresa: clientes.empresa }
  const conds = terminos.map((t) => sql`${textoCliente} LIKE ${'%' + t + '%'}`)

  const todos = await db.select(cols).from(clientes)
    .where(and(alcanceClientes(user), ...conds))
    .limit(6)
  if (todos.length > 0) return todos.map(aRef)

  const alguno = await db.select(cols).from(clientes)
    .where(and(alcanceClientes(user), or(...conds)))
    .limit(6)
  return alguno.map(aRef)
}

/** El cliente que ya venía en el borrador, si el usuario todavía lo puede ver. */
export async function clienteVisible(user: SessionUser, id: string): Promise<ClienteRef | null> {
  const [c] = await db
    .select({ id: clientes.id, nombre: clientes.nombre, apellido: clientes.apellido, empresa: clientes.empresa })
    .from(clientes)
    .where(and(eq(clientes.id, id), alcanceClientes(user)))
    .limit(1)
  return c ? aRef(c) : null
}

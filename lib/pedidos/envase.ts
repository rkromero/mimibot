import { db } from '@/db'
import { productos, marcas } from '@/db/schema'
import { and, eq, inArray } from 'drizzle-orm'
import { MARCA_CON_ENVASE_SLUG } from '@/lib/validations/pedidos'

/** true si alguno de los productos es de la marca CDA: el pedido pide envase
 *  (cristal / negro). El resto de las marcas lleva su propio packaging. */
export async function pedidoLlevaEnvase(productoIds: string[]): Promise<boolean> {
  if (productoIds.length === 0) return false
  const [row] = await db
    .select({ id: productos.id })
    .from(productos)
    .innerJoin(marcas, eq(marcas.id, productos.marcaId))
    .where(and(inArray(productos.id, productoIds), eq(marcas.slug, MARCA_CON_ENVASE_SLUG)))
    .limit(1)
  return !!row
}

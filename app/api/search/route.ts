import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { clientes, productos, contacts } from '@/db/schema'
import { ilike, or, isNull, and, eq } from 'drizzle-orm'
import { buscarLeadsSinCliente, condicionBusquedaCliente } from '@/lib/clientes/busqueda'
import { getSessionContext } from '@/lib/territorios/context'
import { marcaVisibleFilter } from '@/lib/authz/marcas'

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const q = req.nextUrl.searchParams.get('q')?.trim()
    if (!q || q.length < 2) {
      return NextResponse.json({ clientes: [], leads: [], productos: [], contactos: [] })
    }

    const pattern = `%${q}%`
    // Marcas visibles: ventas no encuentran productos de marcas no habilitadas.
    const marcaFilter = await marcaVisibleFilter(session.user)

    const [clientesRows, productosRows, contactosRows, leadsRows] = await Promise.all([
      db
        .select({
          id: clientes.id,
          nombre: clientes.nombre,
          apellido: clientes.apellido,
          empresa: clientes.empresa,
          telefono: clientes.telefono,
          email: clientes.email,
        })
        .from(clientes)
        .where(
          and(
            isNull(clientes.deletedAt),
            condicionBusquedaCliente(q),
          ),
        )
        .limit(6),

      db
        .select({
          id: productos.id,
          nombre: productos.nombre,
          sku: productos.sku,
          precio: productos.precio,
          categoria: productos.categoria,
        })
        .from(productos)
        .where(
          and(
            isNull(productos.deletedAt),
            eq(productos.activo, true),
            or(ilike(productos.nombre, pattern), ilike(productos.sku, pattern)),
            ...(marcaFilter ? [marcaFilter] : []),
          ),
        )
        .limit(6),

      db
        .select({
          id: contacts.id,
          name: contacts.name,
          phone: contacts.phone,
        })
        .from(contacts)
        .where(
          or(ilike(contacts.name, pattern), ilike(contacts.phone, pattern)),
        )
        .limit(4),

      getSessionContext(session.user).then((ctx) => buscarLeadsSinCliente(ctx, q, 6)),
    ])

    return NextResponse.json({
      clientes: clientesRows,
      leads: leadsRows,
      productos: productosRows,
      // El que ya aparece como lead no se repite como contacto
      contactos: contactosRows.filter((c) => !leadsRows.some((l) => l.contactId === c.id)),
    })
  } catch (err) {
    console.error('[search]', err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

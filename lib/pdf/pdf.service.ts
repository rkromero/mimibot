import React from 'react'
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer'
import { db } from '@/db'
import {
  documentCounters,
  documentosEmitidos,
  pedidos,
  empresaConfig,
} from '@/db/schema'
import { eq, sql, and, isNull } from 'drizzle-orm'
import { RemitoDocument } from './remito.template'
import { ProformaDocument } from './proforma.template'
import { armarMarcaTitulo } from './marca-titulo'
import { tituloDocumento, nombreArchivoDocumento } from './nombre-archivo'
import { buscarUltimoDocumento, documentoSigueVigente, hashContenidoPedido } from './documento-vigente'
import { NotFoundError } from '@/lib/errors'
import { completarClienteVinculadoDesdeLead } from '@/lib/clientes/conversion'

export type EmitirDocumentoResult = {
  buffer: Buffer
  numero: number
  /** "Juan Perez - Proforma 000141.pdf": cliente + tipo + número del documento emitido */
  nombreArchivo: string
}

export async function emitirDocumento(
  pedidoId: string,
  tipo: 'remito' | 'proforma',
  emitidoPor: string,
): Promise<EmitirDocumentoResult> {
  // 1. Fetch pedido with all relations
  const pedido = await db.query.pedidos.findFirst({
    where: and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)),
    with: {
      cliente: true,
      vendedor: { columns: { id: true, name: true } },
      items: {
        with: {
          producto: {
            columns: { id: true, nombre: true, descripcion: true },
            with: { marca: { columns: { nombre: true } } },
          },
        },
      },
    },
  })

  if (!pedido) throw new NotFoundError('Pedido')

  // Cliente nacido de un lead (muestras): la dirección/CP/CUIT que se cargaron
  // en el lead después de crear el pedido también tienen que salir en el
  // documento. Completa solo lo que le falta a la ficha, no pisa nada.
  if (pedido.cliente.leadId) {
    const completado = await completarClienteVinculadoDesdeLead(pedido.cliente.leadId)
    if (completado && completado.id === pedido.cliente.id) pedido.cliente = completado
  }

  // 2. Fetch empresa config (id = 1)
  const [config] = await db
    .select()
    .from(empresaConfig)
    .where(eq(empresaConfig.id, 1))
    .limit(1)

  const empresa = {
    nombre: config?.nombre ?? '',
    direccion: config?.direccion ?? undefined,
    telefono: config?.telefono ?? undefined,
    email: config?.email ?? undefined,
    cuit: config?.cuit ?? undefined,
    condicionIva: config?.condicionIva ?? undefined,
    puntoVenta: config?.puntoVenta ?? undefined,
  }

  // 3. Número del documento: el pedido tiene UNA proforma / UN remito vigente.
  // Si ya se emitió y el contenido no cambió, se reutiliza ese número (el
  // cliente siempre ve la misma proforma). Si no, se toma uno nuevo del
  // contador, con lock sobre document_counters.
  const contenidoHash = hashContenidoPedido(pedido)
  const ultimo = await buscarUltimoDocumento(pedidoId, tipo)
  let newNumber = 0

  if (documentoSigueVigente(ultimo, contenidoHash, pedido.updatedAt)) {
    newNumber = ultimo!.numero
  } else {
    await db.transaction(async (tx) => {
      // Lock the counter row
      await tx.execute(
        sql`SELECT * FROM document_counters WHERE tipo = ${tipo} FOR UPDATE`,
      )

      // Fetch current counter (upsert if missing)
      const [counter] = await tx
        .insert(documentCounters)
        .values({ tipo, lastNumber: 0 })
        .onConflictDoUpdate({
          target: documentCounters.tipo,
          set: { lastNumber: documentCounters.lastNumber },
        })
        .returning()

      newNumber = (counter?.lastNumber ?? 0) + 1

      // Update counter
      await tx
        .update(documentCounters)
        .set({ lastNumber: newNumber })
        .where(eq(documentCounters.tipo, tipo))

      // Insert document record
      await tx.insert(documentosEmitidos).values({
        tipo,
        numero: newNumber,
        pedidoId,
        emitidoPor,
        contenidoHash,
      })
    })
  }

  // 4. Build PedidoData
  // Marcas únicas en orden de aparición, con los reemplazos de marcas
  // discontinuadas (CDA → ALIPRO)
  const marcaTitulo = armarMarcaTitulo(
    pedido.items.map((item) => item.producto?.marca?.nombre),
  )

  const pedidoData = {
    id: pedido.id,
    fecha: pedido.fecha,
    clienteNombre: pedido.cliente.nombre,
    clienteApellido: pedido.cliente.apellido,
    clienteEmpresa: pedido.cliente.empresa ?? undefined,
    clienteDireccion: pedido.cliente.direccion ?? undefined,
    clienteBarrio: pedido.cliente.barrio ?? undefined,
    clienteLocalidad: pedido.cliente.localidad ?? undefined,
    clienteProvincia: pedido.cliente.provincia ?? undefined,
    clienteCodigoPostal: pedido.cliente.codigoPostal ?? undefined,
    clienteCuit: pedido.cliente.cuit ?? undefined,
    clienteTelefono: pedido.cliente.telefono ?? undefined,
    clienteEmail: pedido.cliente.email ?? undefined,
    items: pedido.items.map((item) => ({
      productoNombre: item.producto?.nombre ?? 'Producto',
      productoDescripcion: item.producto?.descripcion ?? undefined,
      cantidad: item.cantidad,
      precioUnitario: item.precioUnitario,
      subtotal: item.subtotal,
    })),
    total: pedido.total,
    costoEnvio: pedido.costoEnvio ?? '0',
    marcaTitulo,
    vendedorNombre: pedido.vendedor?.name ?? 'Vendedor',
    empresa,
    // Método de entrega (solo pedidos del rol Agente)
    metodoEntrega: (pedido.metodoEntrega as 'retiro_fabrica' | 'expreso' | null | undefined) ?? null,
    expresoNombre: pedido.expresoNombre ?? undefined,
    expresoDireccion: pedido.expresoDireccion ?? undefined,
    envase: pedido.envase ?? null,
    incluyeMaicena: pedido.incluyeMaicena ?? null,
  }

  // 5. Render PDF. El título ("Juan Perez - Proforma 000141") va en los
  // metadatos del PDF: es lo que sugiere el navegador como nombre al guardar
  // o imprimir a PDF. Mismo número que va impreso en el documento.
  const titulo = tituloDocumento(tipo, pedido.cliente, newNumber)
  let element: React.ReactElement<DocumentProps>

  if (tipo === 'remito') {
    element = React.createElement(RemitoDocument, {
      data: pedidoData,
      numero: newNumber,
      titulo,
    }) as React.ReactElement<DocumentProps>
  } else {
    element = React.createElement(ProformaDocument, {
      data: pedidoData,
      numero: newNumber,
      saldoPendiente: pedido.saldoPendiente,
      titulo,
    }) as React.ReactElement<DocumentProps>
  }

  const buffer = await renderToBuffer(element)

  return {
    buffer: Buffer.from(buffer),
    numero: newNumber,
    nombreArchivo: nombreArchivoDocumento(tipo, pedido.cliente, newNumber),
  }
}

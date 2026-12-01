import type { Session } from 'next-auth'
import { buscarClientes, cargarCatalogo, clienteVisible } from './catalogo'
import { interpretarDictado } from './interpretar'
import { elegirCliente, resolverItems } from './reglas'
import type { BorradorEntrada, BorradorPedido, ClienteRef } from './tipos'

type SessionUser = Session['user']

/**
 * Arma (o corrige) el borrador de un pedido a partir de lo dictado. No crea
 * nada: el pedido se crea recién cuando el usuario confirma en el formulario,
 * por POST /api/pedidos (con todas sus validaciones de siempre).
 */
export async function armarBorradorPorVoz(params: {
  user: SessionUser
  texto: string
  actual: BorradorEntrada | null
}): Promise<BorradorPedido> {
  const { user, texto, actual } = params

  const catalogo = await cargarCatalogo(user)
  const extraccion = await interpretarDictado({ texto, catalogo, actual })
  const resto = resolverItems(extraccion, catalogo)

  // Cliente: lo dictado manda; si es una corrección que no lo menciona, se
  // mantiene el que ya estaba (si el usuario lo sigue pudiendo ver).
  let cliente: ClienteRef | null = null
  let clienteCandidatos: ClienteRef[] = []
  const clienteTexto = extraccion.cliente_texto?.trim() || null

  const mismoQueActual = clienteTexto && actual?.cliente
    && actual.cliente.nombre.toLowerCase().includes(clienteTexto.toLowerCase())

  if (clienteTexto && !mismoQueActual) {
    const elegido = elegirCliente(clienteTexto, await buscarClientes(user, clienteTexto))
    cliente = elegido.cliente
    clienteCandidatos = elegido.candidatos
  } else if (actual?.cliente) {
    cliente = await clienteVisible(user, actual.cliente.id)
  }

  const dudas = [...resto.dudas]
  if (clienteTexto && !cliente && clienteCandidatos.length === 0) {
    dudas.unshift(`No encontré el cliente "${clienteTexto}"`)
  }

  return { cliente, clienteTexto, clienteCandidatos, ...resto, dudas }
}

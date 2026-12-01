import type {
  BorradorPedido, CandidatoProducto, ClienteRef, Extraccion, ItemBorrador, ProductoCatalogo,
} from './tipos'

/** Marca que se asume cuando el dictado no dice ninguna */
export const MARCA_DEFAULT_VOZ = 'CDA'

function aCandidato(p: ProductoCatalogo): CandidatoProducto {
  return { id: p.id, nombre: p.nombre, marca: p.marca, precio: p.precio }
}

/**
 * Convierte la extracción de Claude en un borrador seguro: solo IDs que
 * existen en el catálogo del usuario, cantidades enteras positivas, precio de
 * lista cuando no se dictó, descuento 0–100 y envío ≥ 0. Lo que no cierra
 * queda como pregunta para que el usuario elija en la revisión.
 *
 * El cliente se resuelve aparte (necesita base); acá solo se arma el resto.
 */
export function resolverItems(
  extraccion: Extraccion,
  catalogo: ProductoCatalogo[],
): Pick<BorradorPedido, 'items' | 'descuento' | 'costoEnvio' | 'observaciones' | 'dudas'> {
  const porId = new Map(catalogo.map((p) => [p.id, p]))

  const items: ItemBorrador[] = extraccion.items.map((it) => {
    const candidatos = [...new Set(it.candidatos_ids)]
      .map((id) => porId.get(id))
      .filter((p): p is ProductoCatalogo => !!p)

    let producto = it.producto_id ? porId.get(it.producto_id) ?? null : null
    if (!producto && candidatos.length === 1) producto = candidatos[0]!

    const cantidad = Number.isFinite(it.cantidad) ? Math.round(it.cantidad) : 0
    const precioDictado = it.precio_unitario != null && Number.isFinite(it.precio_unitario) && it.precio_unitario >= 0

    let pregunta: string | null = null
    if (!producto) {
      pregunta = it.pregunta?.trim()
        || (candidatos.length > 1 ? '¿Cuál de estos productos?' : 'No encontré ese producto en el catálogo')
    } else if (cantidad < 1) {
      pregunta = '¿Qué cantidad?'
    }

    return {
      productoId: producto?.id ?? null,
      nombre: producto?.nombre ?? null,
      marca: producto?.marca ?? null,
      cantidad: Math.max(cantidad, 0),
      precioUnitario: precioDictado ? it.precio_unitario : producto ? producto.precio : null,
      precioDictado,
      textoOriginal: it.texto,
      candidatos: producto ? [] : candidatos.slice(0, 6).map(aCandidato),
      pregunta,
    }
  })

  const descuento = extraccion.descuento_pct != null && Number.isFinite(extraccion.descuento_pct)
    ? Math.min(100, Math.max(0, extraccion.descuento_pct))
    : 0
  const costoEnvio = extraccion.costo_envio != null && Number.isFinite(extraccion.costo_envio)
    ? Math.max(0, extraccion.costo_envio)
    : 0

  return {
    items,
    descuento,
    costoEnvio,
    observaciones: extraccion.observaciones?.trim() || null,
    dudas: extraccion.dudas.map((d) => d.trim()).filter(Boolean),
  }
}

/** Palabras del dictado que no sirven para buscar un cliente */
const STOPWORDS = new Set([
  'cliente', 'al', 'a', 'el', 'la', 'los', 'las', 'de', 'del', 'para', 'y', 'en',
  'sr', 'sra', 'señor', 'señora', 'don', 'doña',
])

/** Normaliza para comparar: minúsculas y sin acentos. */
export function normalizar(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
}

/** Términos de búsqueda de cliente a partir de lo dictado ("al cliente test" → ["test"]) */
export function terminosCliente(texto: string): string[] {
  return normalizar(texto)
    .split(/[^a-z0-9ñ]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
}

/**
 * Decide el cliente a partir de los resultados de búsqueda: si hay uno solo,
 * o uno cuyo nombre coincide exacto con lo dictado, se elige; si no, quedan
 * como candidatos para que el usuario elija.
 */
export function elegirCliente(
  texto: string,
  resultados: ClienteRef[],
): { cliente: ClienteRef | null; candidatos: ClienteRef[] } {
  if (resultados.length === 1) return { cliente: resultados[0]!, candidatos: [] }
  const dicho = terminosCliente(texto).join(' ')
  const exacto = resultados.filter((r) => terminosCliente(r.nombre).join(' ') === dicho)
  if (exacto.length === 1) return { cliente: exacto[0]!, candidatos: [] }
  return { cliente: null, candidatos: resultados.slice(0, 6) }
}

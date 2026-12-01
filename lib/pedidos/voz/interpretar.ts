import Anthropic from '@anthropic-ai/sdk'
import { anthropic } from '@/lib/claude/client'
import { AppError } from '@/lib/errors'
import { MARCA_DEFAULT_VOZ } from './reglas'
import {
  EXTRACCION_JSON_SCHEMA, extraccionSchema,
  type BorradorEntrada, type Extraccion, type ProductoCatalogo,
} from './tipos'

const MODELO_PEDIDO_VOZ = 'claude-opus-5-5'

// Fijo (sin datos del pedido) para que quede cacheado entre dictados
const SYSTEM = `Sos el asistente que arma pedidos de una fábrica de alfajores a partir de lo que dicta un vendedor (texto transcripto de un audio, puede tener errores de transcripción).

Devolvé SIEMPRE el pedido completo en el formato pedido.

Reglas:
- Productos: elegí SOLO ids del catálogo que te paso. Nunca inventes ids.
- Marca: si el vendedor no dice marca, es ${MARCA_DEFAULT_VOZ}. Si ${MARCA_DEFAULT_VOZ} no está en el catálogo (ese vendedor no la vende), elegí entre las marcas que sí están y, si hay más de una posible, preguntá. Marcas mal transcriptas (por ejemplo "CDS", "c de a") se corrigen a la marca del catálogo más parecida.
- Unidades: si dice "N alfajores" la cantidad es en UNIDADES: elegí un producto que se vende por unidad (unidad_venta = unidad), no una caja. Solo si dice "cajas" usá un producto por caja y la cantidad son cajas.
- Errores de transcripción en pesos: "670 gramos" o "de 70 gramos" suelen ser "70 gramos". Usá el peso para elegir el producto.
- Si queda ambiguo (por ejemplo no dijo si es blanco o negro, o hay varios pesos posibles): producto_id = null, candidatos_ids con las opciones posibles del catálogo (máximo 6) y pregunta con lo que hay que aclarar ("¿Blanco o negro?"). No adivines.
- Si no encontrás nada parecido en el catálogo: producto_id = null, candidatos_ids vacío y pregunta explicando qué no encontraste.
- Precio: precio_unitario solo si el vendedor dijo un precio; es POR UNIDAD. Si no dijo precio, null (se usa el de lista).
- cliente_texto: el nombre del cliente tal como lo dijo ("al cliente test" → "test"). null si no lo dijo.
- descuento_pct: porcentaje de descuento si lo dijo (ej "10 por ciento de descuento" → 10), si no null.
- costo_envio: monto del envío en pesos si lo dijo, si no null.
- observaciones: indicaciones extra para el pedido que no sean productos, descuento, envío ni cliente; si no hay, null.
- texto: para cada ítem, lo que entendiste del dictado ("200 alfajores blanco 70gr CDA").
- dudas: cualquier otra cosa que no te quedó clara, en frases cortas. Vacío si no hay.

Correcciones: si te paso un pedido actual, el dictado es una corrección. Aplicá SOLO lo que pide ("sacá el de 20", "que sean 300", "el precio del blanco es 800", "agregá 50 negros", "es para el cliente Pérez") y devolvé el pedido completo con el resto igual. Mantené el producto_id de los ítems que no cambian.`

function lineaCatalogo(p: ProductoCatalogo): string {
  return `${p.id} | ${p.marca} | ${p.nombre} | peso_g: ${p.pesoG ?? '-'} | unidad_venta: ${p.unidadVenta} | precio: ${p.precio}`
}

function describirActual(b: BorradorEntrada): string {
  return JSON.stringify({
    cliente: b.cliente?.nombre ?? null,
    items: b.items.map((i) => ({
      producto_id: i.productoId,
      producto: i.nombre,
      dictado: i.textoOriginal || null,
      cantidad: i.cantidad,
      precio_unitario: i.precioUnitario,
    })),
    descuento_pct: b.descuento,
    costo_envio: b.costoEnvio,
    observaciones: b.observaciones,
  })
}

/**
 * Pasa lo dictado (y, si es una corrección, el pedido actual) a Claude y
 * devuelve la extracción validada. Las reglas de negocio finales (ids
 * válidos, precios de lista, límites) las aplica `resolverItems`.
 */
export async function interpretarDictado(params: {
  texto: string
  catalogo: ProductoCatalogo[]
  actual: BorradorEntrada | null
}): Promise<Extraccion> {
  const { texto, catalogo, actual } = params

  const contenido = [
    `CATÁLOGO (id | marca | nombre | peso | unidad | precio):\n${catalogo.map(lineaCatalogo).join('\n')}`,
    actual ? `PEDIDO ACTUAL:\n${describirActual(actual)}` : null,
    `${actual ? 'CORRECCIÓN DICTADA' : 'DICTADO'}:\n${texto}`,
  ].filter(Boolean).join('\n\n')

  // El SDK instalado (0.37) no tipa output_config ni fallbacks: se mandan
  // como campos extra del body, que el SDK envía tal cual.
  const body = {
    model: MODELO_PEDIDO_VOZ,
    max_tokens: 16000,
    system: [{ type: 'text' as const, text: SYSTEM, cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content: contenido }],
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: EXTRACCION_JSON_SCHEMA },
    },
    // Si el modelo declina, el API reintenta en otro modelo dentro del mismo llamado
    fallbacks: 'default',
  }

  let respuesta: Anthropic.Message
  try {
    respuesta = await anthropic.messages.create(
      body as unknown as Anthropic.MessageCreateParamsNonStreaming,
      { headers: { 'anthropic-beta': 'server-side-fallback-2026-07-01' }, timeout: 60_000 },
    )
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      throw new AppError('Hay mucha demanda, probá de nuevo en un momento', 503, 'IA_OCUPADA')
    }
    if (err instanceof Anthropic.APIError) {
      console.error('[pedido-voz] Claude', err.status, err.message)
      throw new AppError('No se pudo interpretar el pedido, probá de nuevo', 502, 'IA_ERROR')
    }
    throw err
  }

  if (respuesta.stop_reason === 'refusal' as Anthropic.Message['stop_reason']) {
    throw new AppError('No se pudo interpretar el pedido. Probá dictarlo de otra forma', 422, 'IA_RECHAZO')
  }

  const textoJson = respuesta.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')

  let crudo: unknown
  try {
    crudo = JSON.parse(textoJson)
  } catch {
    console.error('[pedido-voz] respuesta no es JSON:', textoJson.slice(0, 300))
    throw new AppError('No se pudo interpretar el pedido, probá de nuevo', 502, 'IA_FORMATO')
  }
  const parsed = extraccionSchema.safeParse(crudo)
  if (!parsed.success) {
    console.error('[pedido-voz] respuesta con formato inesperado:', parsed.error.issues[0])
    throw new AppError('No se pudo interpretar el pedido, probá de nuevo', 502, 'IA_FORMATO')
  }
  return parsed.data
}

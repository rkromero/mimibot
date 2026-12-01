import { z } from 'zod'

/** Producto tal como se le muestra a Claude y se usa para resolver el borrador */
export type ProductoCatalogo = {
  id: string
  nombre: string
  marca: string
  pesoG: number | null
  unidadVenta: string
  precio: number
}

export type ClienteRef = { id: string; nombre: string }

export type CandidatoProducto = { id: string; nombre: string; marca: string; precio: number }

/** Ítem del pedido dictado. productoId null = hay que preguntar cuál es. */
export type ItemBorrador = {
  productoId: string | null
  nombre: string | null
  marca: string | null
  cantidad: number
  precioUnitario: number | null
  /** true si el precio lo dijo el usuario (si no, es el de lista) */
  precioDictado: boolean
  /** Lo que se entendió del dictado para este ítem ("200 alfajores 70gr CDA") */
  textoOriginal: string
  candidatos: CandidatoProducto[]
  pregunta: string | null
}

export type BorradorPedido = {
  cliente: ClienteRef | null
  clienteTexto: string | null
  clienteCandidatos: ClienteRef[]
  items: ItemBorrador[]
  descuento: number
  costoEnvio: number
  observaciones: string | null
  dudas: string[]
}

// ─── Lo que devuelve Claude (structured output) ──────────────────────────────

export const extraccionSchema = z.object({
  cliente_texto: z.string().nullable(),
  items: z.array(z.object({
    texto: z.string(),
    producto_id: z.string().nullable(),
    candidatos_ids: z.array(z.string()),
    cantidad: z.number(),
    precio_unitario: z.number().nullable(),
    pregunta: z.string().nullable(),
  })),
  descuento_pct: z.number().nullable(),
  costo_envio: z.number().nullable(),
  observaciones: z.string().nullable(),
  dudas: z.array(z.string()),
})
export type Extraccion = z.infer<typeof extraccionSchema>

/** JSON Schema equivalente para output_config.format (structured outputs) */
export const EXTRACCION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cliente_texto', 'items', 'descuento_pct', 'costo_envio', 'observaciones', 'dudas'],
  properties: {
    cliente_texto: { type: ['string', 'null'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['texto', 'producto_id', 'candidatos_ids', 'cantidad', 'precio_unitario', 'pregunta'],
        properties: {
          texto: { type: 'string' },
          producto_id: { type: ['string', 'null'] },
          candidatos_ids: { type: 'array', items: { type: 'string' } },
          cantidad: { type: 'integer' },
          precio_unitario: { type: ['number', 'null'] },
          pregunta: { type: ['string', 'null'] },
        },
      },
    },
    descuento_pct: { type: ['number', 'null'] },
    costo_envio: { type: ['number', 'null'] },
    observaciones: { type: ['string', 'null'] },
    dudas: { type: 'array', items: { type: 'string' } },
  },
} as const

// ─── Borrador que manda el cliente para corregir por voz ────────────────────

export const borradorEntradaSchema = z.object({
  cliente: z.object({ id: z.string().uuid(), nombre: z.string().max(300) }).nullable(),
  items: z.array(z.object({
    productoId: z.string().uuid().nullable(),
    nombre: z.string().max(300).nullable(),
    cantidad: z.number().int().min(0).max(1_000_000),
    precioUnitario: z.number().min(0).nullable(),
    textoOriginal: z.string().max(500).optional().default(''),
  })).max(100),
  descuento: z.number().min(0).max(100).default(0),
  costoEnvio: z.number().min(0).default(0),
  observaciones: z.string().max(2000).nullable().default(null),
})
export type BorradorEntrada = z.infer<typeof borradorEntradaSchema>

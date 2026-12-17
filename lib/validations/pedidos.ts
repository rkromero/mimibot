import { z } from 'zod'

export const ENVASES = ['cristal', 'negro'] as const
export type Envase = (typeof ENVASES)[number]
export const ENVASE_LABEL: Record<Envase, string> = { cristal: 'Cristal', negro: 'Negro' }

/** Solo los pedidos con productos de esta marca eligen envase (cristal / negro);
 *  las demás marcas llevan su propio packaging. */
export const MARCA_CON_ENVASE_SLUG = 'cda'

/** Por nombre de marca (marcaNombre de /api/productos), para el front. */
export function esMarcaConEnvase(marcaNombre: string | null | undefined): boolean {
  return (marcaNombre ?? '').trim().toLowerCase() === MARCA_CON_ENVASE_SLUG
}

const pedidoItemSchema = z.object({
  productoId: z.string().uuid('ID de producto inválido'),
  cantidad: z
    .number()
    .int('La cantidad debe ser un entero')
    .positive('La cantidad debe ser mayor a 0'),
  // Precio unitario opcional: si se omite, el backend usa el precio del producto.
  precioUnitario: z.number().nonnegative('El precio no puede ser negativo').optional(),
})

export const createPedidoSchema = z.object({
  clienteId: z.string().uuid('ID de cliente inválido'),
  fecha: z.string().optional().nullable(),
  observaciones: z.string().max(2000).optional().nullable(),
  items: z
    .array(pedidoItemSchema)
    .min(1, 'El pedido debe tener al menos un ítem'),
  // Gerente cargando en nombre de un agente
  vendedorId: z.string().uuid().optional().nullable(),
  descuento: z.number().min(0).max(100).optional().default(0),
  // Costo de envío (concepto "Envío") que el agente ingresa al cargar el pedido
  costoEnvio: z.number().min(0).optional().default(0),
  // Método de entrega — solo aplica al rol Agente; ignorado para Vendedor
  metodoEntrega: z.enum(['retiro_fabrica', 'expreso']).optional().nullable(),
  expresoNombre: z.string().max(200).optional().nullable(),
  expresoDireccion: z.string().max(500).optional().nullable(),
  // Envase con el que se arma el pedido: obligatorio solo si lleva productos
  // CDA (lo valida la ruta); en las demás marcas se ignora.
  envase: z.enum(ENVASES, { errorMap: () => ({ message: 'Elegí el envase: cristal o negro' }) }).optional().nullable(),
})

export const updatePedidoSchema = z.object({
  estado: z
    .enum(['pendiente', 'pendiente_aprobacion', 'confirmado', 'listo_para_repartir', 'en_reparto', 'entregado', 'cancelado'])
    .optional(),
  observaciones: z.string().max(2000).nullable().optional(),
  fecha: z.string().nullable().optional(),
  items: z
    .array(z.object({
      productoId: z.string().uuid('ID de producto inválido'),
      cantidad: z.number().int('La cantidad debe ser un entero').positive('La cantidad debe ser mayor a 0'),
      precioUnitario: z.number().nonnegative('El precio no puede ser negativo').optional(),
    }))
    .min(1, 'El pedido debe tener al menos un ítem')
    .optional(),
  descuento: z.number().min(0).max(100).optional(),
})

export const registrarPagoSchema = z.object({
  monto: z
    .string()
    .min(1, 'El monto es requerido')
    .refine((val) => {
      const num = parseFloat(val)
      return !isNaN(num) && num > 0
    }, 'El monto debe ser un número mayor a 0'),
  fecha: z.string().optional().nullable(),
  descripcion: z.string().max(500).optional().nullable(),
})

export type CreatePedidoInput = z.infer<typeof createPedidoSchema>
export type UpdatePedidoInput = z.infer<typeof updatePedidoSchema>
export type RegistrarPagoInput = z.infer<typeof registrarPagoSchema>

/** Un mail se guarda como código HTML. Los que vinieron cargados están en bloques hasta que se editan. */
import { z } from 'zod'
import { htmlDeBloques } from './plantilla'

export const ICONOS = [
  'balanza', 'bandera', 'barras', 'cafe', 'caja', 'cal', 'camara', 'camion', 'candado', 'chat', 'check', 'doc',
  'envase', 'escudo', 'estrella', 'fabrica', 'foco', 'gente', 'insta', 'lapiz', 'lista', 'local', 'lupa', 'mano',
  'peso', 'regalo', 'reloj', 'repetir', 'sol', 'tag', 'tel', 'x',
] as const

export const FONDOS = ['rojo', 'carbon', 'claro', 'blanco'] as const

const texto = z.string().trim().max(3000)
/** Imagen propia (/mails/…) o subida desde el CRM (/api/mails/imagen/…) */
const src = z.string().regex(/^(\/mails\/[\w.-]+|\/api\/mails\/imagen\/[\w.-]+)$/, 'Imagen inválida')

export const bloqueSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('parrafo'), texto }),
  z.object({ tipo: z.literal('nota'), texto }),
  z.object({ tipo: z.literal('resumen'), texto }),
  z.object({ tipo: z.literal('cita'), texto }),
  z.object({ tipo: z.literal('imagen'), src, alt: z.string().max(500) }),
  z.object({
    tipo: z.literal('puntos'),
    items: z.array(z.object({ icono: z.enum(ICONOS), titulo: texto, texto })).min(1).max(12),
  }),
  z.object({ tipo: z.literal('tabla'), titulo: texto, filas: z.array(z.array(texto).min(2).max(4)).min(2).max(30) }),
  z.object({ tipo: z.literal('lista'), titulo: texto, items: z.array(texto).min(1).max(30) }),
])
export type Bloque = z.infer<typeof bloqueSchema>

export const contenidoSchema = z.object({
  /** Arriba a la derecha: a quién le habla y qué número es */
  etiqueta: z.string().trim().max(60),
  detalle: z.string().trim().max(60),
  titulo: z.string().trim().min(1, 'Falta el título').max(200),
  fondo: z.enum(FONDOS),
  portada: z.object({ src, alt: z.string().max(500) }).nullable(),
  bloques: z.array(bloqueSchema).max(60),
  /** Franja final con el botón de WhatsApp */
  proximo: texto,
  boton: z.string().trim().max(60),
  whatsapp: z.string().trim().max(500),
  /** Por qué lo recibe, al lado del enlace de baja */
  motivo: z.string().trim().max(300),
})
export type ContenidoMail = z.infer<typeof contenidoSchema>

export const mailSchema = z.object({
  nombre: z.string().trim().min(1, 'Poné un nombre').max(150),
  asunto: z.string().trim().min(1, 'Falta el asunto').max(200),
  previo: z.string().trim().max(250),
  html: z.string().trim().min(1, 'Falta el código HTML').max(500_000, 'El código es demasiado largo'),
})
export type MailInput = z.infer<typeof mailSchema>

const htmlSchema = z.object({ html: z.string().min(1) })

/** El código de un mail guardado, esté como HTML o todavía en bloques. */
export function htmlDe(contenido: unknown): string {
  const r = htmlSchema.safeParse(contenido)
  return r.success ? r.data.html : htmlDeBloques(contenidoSchema.parse(contenido))
}

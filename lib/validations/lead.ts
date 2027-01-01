import { CANALES } from '@/lib/leads/canal'
import { CODIGOS_ARQUETIPO } from '@/lib/leads/arquetipo'
import { CODIGOS_MOTIVO_PERDIDA } from '@/lib/leads/motivos-perdida'
import { RECORDATORIO_NOTA_MAX, esFechaDia } from '@/lib/leads/recordatorio'
import { normalizeCuit } from '@/lib/validations/clientes'
import { z } from 'zod'

export const createLeadSchema = z.object({
  contactName: z.string().min(1).max(200),
  /** Empresa / marca del contacto */
  empresa: z.string().max(200).optional().nullable(),
  contactPhone: z.string().max(20).optional().nullable(),
  contactEmail: z.string().email().optional().nullable(),
  stageId: z.string().uuid(),
  source: z.enum(['whatsapp', 'landing', 'manual']).default('manual'),
  assignedTo: z.string().uuid().optional().nullable(),
  budget: z.string().optional().nullable(),
  productInterest: z.string().max(500).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  direccion: z.string().max(300).optional().nullable(),
  localidad: z.string().max(120).optional().nullable(),
  tags: z.array(z.string().uuid()).optional(),
  /** Mandar la plantilla de apertura por WhatsApp al crearlo (si tiene teléfono) */
  enviarApertura: z.boolean().optional(),
})

/** Asignación masiva: varios leads a un agente (null = dejarlos sin asignar). */
export const ASIGNAR_LEADS_MAX = 500
export const asignarLeadsSchema = z.object({
  leadIds: z.array(z.string().uuid())
    .min(1, 'Elegí al menos un lead')
    .max(ASIGNAR_LEADS_MAX, `Máximo ${ASIGNAR_LEADS_MAX} leads por vez`)
    .transform((ids) => [...new Set(ids)]),
  assignedTo: z.string().uuid().nullable(),
})
export type AsignarLeadsInput = z.infer<typeof asignarLeadsSchema>

export const updateLeadSchema = z.object({
  stageId: z.string().uuid().optional(),
  empresa: z.string().max(200).nullable().optional(),
  /** Se guarda en el contacto; vacío lo borra */
  email: z.string().trim().toLowerCase().email('Ese mail no es válido').max(200).nullable().optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  budget: z.string().nullable().optional(),
  productInterest: z.string().max(500).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  direccion: z.string().max(300).nullable().optional(),
  localidad: z.string().max(120).nullable().optional(),
  provincia: z.string().max(100).nullable().optional(),
  codigoPostal: z.string().max(10).nullable().optional(),
  /** CUIT o DNI: mismo tratamiento que en clientes (trim, vacío → null) */
  cuit: z.string().max(20).nullable().optional().transform(normalizeCuit),
  botEnabled: z.boolean().optional(),
  customFields: z.record(z.unknown()).optional(),
  /** Corrección a mano del arquetipo; null lo borra (ver lib/leads/arquetipo.ts) */
  arquetipo: z.enum(CODIGOS_ARQUETIPO).nullable().optional(),
  /** Al mover a Cerrado Perdido: por qué se pierde */
  motivoPerdida: z.enum(CODIGOS_MOTIVO_PERDIDA).optional(),
  motivoPerdidaDetalle: z.string().max(300).nullable().optional(),
})

// ─── Intake público (formularios de landings) ─────────────────────────────────
// Cada landing manda un payload distinto: la de ALIPRO usa claves en español
// (nombre/whatsapp/origen + campos de calificación), la de Compañía de
// Alfajores manda nombre/telefono/producto/volumen, y el shape original
// (name/phone/source) se sigue aceptando. El schema tolera todos los alias y
// normalizeIntake() los reduce a un único shape.

const vacioAUndefined = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? undefined : v

const texto = (max: number) => z.preprocess(vacioAUndefined, z.string().max(max).optional())

export const intakeSchema = z
  .object({
    name: texto(200),
    email: z.preprocess(vacioAUndefined, z.string().email().optional()),
    phone: texto(30),
    message: texto(5000),
    source: texto(100),
    // alias en español
    nombre: texto(200),
    whatsapp: texto(30),
    telefono: texto(30),
    mensaje: texto(5000),
    origen: texto(100),
    // extras estructurados que enriquecen el lead
    empresa: texto(200),
    producto: texto(200),
    // dirección (para envío de muestras); ciudad/localidad son sinónimos
    direccion: texto(300),
    domicilio: texto(300),
    ciudad: texto(120),
    localidad: texto(120),
  })
  .passthrough()
  .refine((d) => Boolean(d.name ?? d.nombre), { message: 'Falta el nombre' })

export type IntakeNormalized = {
  name: string
  email: string | null
  phone: string | null
  message: string | null
  source: string
  empresa: string | null
  producto: string | null
  direccion: string | null
  localidad: string | null
  extras: Record<string, unknown>
}

// claves ya normalizadas (o irrelevantes) que no van a extras
const CAMPOS_BASE = new Set([
  'name', 'nombre', 'email', 'phone', 'whatsapp', 'telefono',
  'message', 'mensaje', 'source', 'origen', 'empresa', 'producto',
  'direccion', 'domicilio', 'ciudad', 'localidad',
  'empresa_web', 'fecha',
])

export function normalizeIntake(data: z.infer<typeof intakeSchema>): IntakeNormalized {
  const extras: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) {
    if (CAMPOS_BASE.has(k) || v == null || v === '') continue
    extras[k] = v
  }
  return {
    name: (data.name ?? data.nombre ?? '').trim(),
    email: data.email ?? null,
    phone: data.phone ?? data.whatsapp ?? data.telefono ?? null,
    message: data.message ?? data.mensaje ?? null,
    source: (data.source ?? data.origen ?? 'landing').trim(),
    empresa: data.empresa ?? null,
    producto: data.producto ?? null,
    direccion: data.direccion ?? data.domicilio ?? null,
    localidad: data.ciudad ?? data.localidad ?? null,
    extras,
  }
}

// Orden y etiquetas del resumen que se inserta como mensaje en el inbox.
// Pares (clave, etiqueta): claves distintas pueden compartir etiqueta porque
// las landings nombran igual a lo mismo (cantidad/volumen).
const ETIQUETAS_RESUMEN: Array<[string, string]> = [
  ['empresa', 'Empresa'],
  ['marca', 'Marca registrada'],
  ['direccion', 'Dirección'],
  ['localidad', 'Localidad'],
  ['provincia', 'Provincia'],
  ['producto', 'Producto'],
  ['cantidad', 'Volumen mensual'],
  ['volumen', 'Volumen mensual'],
  ['envasado', 'Envasado'],
  ['packaging', 'Packaging'],
  ['acepta_inversion_bobina', 'Acepta inversión en bobina'],
  ['inversionEstimada', 'Inversión estimada'],
  ['plazo', 'Plazo'],
  ['canal', 'Canal de venta'],
  ['situacion', 'Situación'],
  ['segmento', 'Segmento'],
  ['canal_origen', 'Llegó desde'],
  ['utm_campaign', 'Campaña'],
  ['lead_grade', 'Calificación'],
  ['lead_score', 'Puntaje'],
]

export function buildIntakeResumen(d: IntakeNormalized): string {
  const campos: Record<string, unknown> = { ...d.extras }
  if (d.empresa) campos['empresa'] = d.empresa
  if (d.producto) campos['producto'] = d.producto
  if (d.direccion) campos['direccion'] = d.direccion
  if (d.localidad) campos['localidad'] = d.localidad

  const lineas: string[] = [`Nueva consulta desde ${d.source}`, '']
  const vistas = new Set<string>()
  for (const [clave, etiqueta] of ETIQUETAS_RESUMEN) {
    const v = campos[clave]
    if (v == null || v === '' || vistas.has(etiqueta)) continue
    vistas.add(etiqueta)
    lineas.push(`${etiqueta}: ${String(v)}`)
  }
  if (d.message) lineas.push('', `Mensaje: ${d.message}`)
  return lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export const leadFiltersSchema = z.object({
  agentId: z.string().uuid().optional(),
  tagId: z.string().uuid().optional(),
  source: z.enum(['whatsapp', 'landing', 'manual']).optional(),
  search: z.string().max(200).optional(),
  stageId: z.string().uuid().optional(),
  /** Un solo lead, para refrescar su tarjeta */
  leadId: z.string().uuid().optional(),
  /** 'responder' = el cliente espera respuesta (ver lib/leads/espera.ts) */
  espera: z.enum(['responder']).optional(),
  /** 'hoy' = recordatorio de llamada de hoy o vencido · 'todos' = con recordatorio */
  recordatorio: z.enum(['hoy', 'todos']).optional(),
  /** 'sin_avisar' = muestra entregada a la que todavía no se le avisó al cliente (ver lib/leads/muestra-aviso.ts) */
  muestra: z.enum(['sin_avisar']).optional(),
  /** De dónde vino el lead (customFields.canal_origen, ver lib/leads/canal.ts) */
  canal: z.enum(CANALES).optional(),
  /** Tipo de cliente (customFields.arquetipo, ver lib/leads/arquetipo.ts) */
  arquetipo: z.enum(CODIGOS_ARQUETIPO).optional(),
})

// ─── Recordatorio de llamada del lead ─────────────────────────────────────────
// Día calendario (YYYY-MM-DD, sin hora) y nota corta. Ver lib/leads/recordatorio.ts.
export const recordatorioLeadSchema = z.object({
  fecha: z.string().refine(esFechaDia, 'Fecha inválida: usá el formato AAAA-MM-DD'),
  nota: z
    .string()
    .trim()
    .max(RECORDATORIO_NOTA_MAX, `La nota no puede superar los ${RECORDATORIO_NOTA_MAX} caracteres`)
    .nullable()
    .optional(),
})

// ─── Muestra CDA desde el lead ────────────────────────────────────────────────
// Mismo paso "Entrega" que cargan los agentes al crear un pedido: retiro en
// fábrica o envío por expreso (y cuál). El método es obligatorio para que
// fábrica sepa qué muestras se retiran y cuáles hay que despachar.
export const muestraLeadSchema = z.object({
  metodoEntrega: z.enum(['retiro_fabrica', 'expreso'], {
    errorMap: () => ({ message: 'Indicá cómo se entrega la muestra: retiro en fábrica o envío por expreso' }),
  }),
  expresoNombre: z.string().trim().max(200).optional().nullable(),
  expresoDireccion: z.string().trim().max(500).optional().nullable(),
  // Obligatorio: fábrica tiene que saber si la muestra va con maicena
  incluyeMaicena: z.boolean({
    required_error: 'Indicá si la muestra incluye maicena',
    invalid_type_error: 'Indicá si la muestra incluye maicena',
  }),
})

export type CreateLeadInput = z.infer<typeof createLeadSchema>
export type MuestraLeadInput = z.infer<typeof muestraLeadSchema>
export type RecordatorioLeadInput = z.infer<typeof recordatorioLeadSchema>
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>
export type IntakeInput = z.infer<typeof intakeSchema>
export type LeadFilters = z.infer<typeof leadFiltersSchema>

import React from 'react'
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer'
import { db } from '@/db'
import { propuestas, empresaConfig } from '@/db/schema'
import { eq, and, isNull } from 'drizzle-orm'
import { NotFoundError, ConflictError } from '@/lib/errors'
import { limpiarEmpresa, nombrePersona } from '@/lib/clientes/nombre'
import {
  propuestaSnapshotPdfSchema,
  propuestaResultadoSchema,
  PROPUESTA_SNAPSHOT_PDF_DEFAULTS,
} from '@/lib/validations/cotizador'
import {
  PropuestaDocument,
  formatNumeroPropuesta,
  type PropuestaPdfData,
} from './propuesta.template'

type PropuestaRow = typeof propuestas.$inferSelect

type ContactoLead = {
  name: string
  phone: string | null
  email: string | null
}

type EmpresaInfo = {
  nombre: string
  cuit: string | null
  direccion: string | null
  telefono: string | null
  email: string | null
}

export type GenerarPropuestaPdfResult = {
  buffer: Buffer
  numero: number
  filename: string
  leadId: string | null
  estado: PropuestaRow['estado']
}

// Arma los datos del PDF EXCLUSIVAMENTE desde el snapshot y el resultado
// congelados en la propuesta — nunca desde la config vigente del cotizador.
// Los jsonb se leen validados con zod: un snapshot viejo (sin
// condicionesComerciales) o inesperado degrada a defaults sin reventar.
// Exportada para poder testear esa garantía en aislamiento.
export function armarDatosPropuestaPdf(
  propuesta: PropuestaRow,
  contacto: ContactoLead,
  empresaLead: string | null,
  vendedorNombre: string,
  empresa: EmpresaInfo,
): PropuestaPdfData {
  const snapParsed = propuestaSnapshotPdfSchema.safeParse(propuesta.snapshot)
  const snapshot = snapParsed.success ? snapParsed.data : PROPUESTA_SNAPSHOT_PDF_DEFAULTS
  const resParsed = propuestaResultadoSchema.safeParse(propuesta.resultado)
  const resultado = resParsed.success ? resParsed.data : { escenarios: [] }

  return {
    numero: propuesta.numero,
    fechaEmision: propuesta.createdAt,
    vigenteHasta: propuesta.vigenteHasta,
    cliente: {
      nombre: contacto.name,
      empresa: empresaLead,
      telefono: contacto.phone,
      email: contacto.email,
    },
    cantidad: propuesta.cantidad,
    gramaje: propuesta.gramaje,
    packaging: propuesta.packaging,
    escenarios: resultado.escenarios,
    condicionesComerciales: snapshot.condicionesComerciales,
    condicionesPackagingPersonalizado: snapshot.condicionesPackagingPersonalizado,
    validezDias: snapshot.validezDias,
    vendedorNombre,
    empresa,
  }
}

type DestinatarioPropuesta = {
  lead: { empresa: string | null; customFields: unknown; contact: ContactoLead } | null
  cliente?: {
    nombre: string
    apellido: string
    empresa: string | null
    telefono: string | null
    email: string | null
  } | null
}

/** A nombre de quién sale el PDF: el cliente, o el contacto del lead. */
function datosDestinatario({ lead, cliente }: DestinatarioPropuesta): { contacto: ContactoLead; empresa: string | null } {
  if (cliente) {
    // Los clientes convertidos de un lead sin apellido lo tienen cargado como "-"
    const apellido = cliente.apellido.trim() === '-' ? null : cliente.apellido
    return {
      contacto: { name: nombrePersona({ nombre: cliente.nombre, apellido }), phone: cliente.telefono, email: cliente.email },
      empresa: limpiarEmpresa(cliente.empresa),
    }
  }
  if (!lead) throw new NotFoundError('Destinatario de la propuesta')

  // Empresa / marca del lead (columna propia; customFields.empresa es el
  // dato viejo de las landings, por si algún lead no se migró)
  const customFields = (lead.customFields ?? {}) as Record<string, unknown>
  const empresa =
    lead.empresa?.trim() || (typeof customFields['empresa'] === 'string' ? customFields['empresa'] : null)
  return { contacto: lead.contact, empresa }
}

export async function generarPropuestaPdf(propuestaId: string): Promise<GenerarPropuestaPdfResult> {
  const propuesta = await db.query.propuestas.findFirst({
    where: and(eq(propuestas.id, propuestaId), isNull(propuestas.deletedAt)),
    with: {
      lead: { with: { contact: true } },
      cliente: { columns: { nombre: true, apellido: true, empresa: true, telefono: true, email: true } },
      creadoPor: { columns: { name: true } },
    },
  })
  if (!propuesta) throw new NotFoundError('Propuesta')

  if (propuesta.estado === 'pendiente_aprobacion') {
    throw new ConflictError(
      'La propuesta está pendiente de aprobación del descuento: un administrador debe aprobarla antes de generar el PDF.',
    )
  }

  const [config] = await db
    .select()
    .from(empresaConfig)
    .where(eq(empresaConfig.id, 1))
    .limit(1)

  const destinatario = datosDestinatario(propuesta)

  const data = armarDatosPropuestaPdf(
    propuesta,
    destinatario.contacto,
    destinatario.empresa,
    propuesta.creadoPor.name ?? 'Vendedor',
    {
      nombre: config?.nombre || 'ALIPRO',
      cuit: config?.cuit ?? null,
      direccion: config?.direccion ?? null,
      telefono: config?.telefono ?? null,
      email: config?.email ?? null,
    },
  )

  const element = React.createElement(PropuestaDocument, { data }) as React.ReactElement<DocumentProps>
  const buffer = await renderToBuffer(element)

  return {
    buffer: Buffer.from(buffer),
    numero: propuesta.numero,
    filename: `${formatNumeroPropuesta(propuesta.numero)}.pdf`,
    leadId: propuesta.leadId,
    estado: propuesta.estado,
  }
}

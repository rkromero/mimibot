/**
 * Plantillas de marketing reemplazadas por versiones de utilidad.
 *
 * Meta limita las plantillas de marketing (error 131049 "healthy ecosystem
 * engagement") y las cobra más del doble que las de utilidad. Cada plantilla
 * de marketing tiene acá su reemplazo de utilidad: mientras Meta no apruebe el
 * reemplazo se sigue usando la de marketing; apenas queda aprobado (y se
 * sincroniza), los envíos automáticos usan el reemplazo y la de marketing
 * deja de mostrarse en los selectores y en Ajustes, para no confundirlas.
 */
import { db } from '@/db'
import { whatsappTemplates } from '@/db/schema'

export const REEMPLAZOS_UTILIDAD: Readonly<Record<string, string>> = {
  apertura_general: 'apertura_lead',
  muestra_enviada: 'aviso_muestra_despachada',
  muestra_seguimiento: 'consulta_muestra_recibida',
  propuesta_recordatorio: 'recordatorio_cotizacion',
  propuesta_vence: 'aviso_vencimiento_cotizacion',
  seguimiento_propuesta: 'seguimiento_cotizacion',
  ultimo_seguimiento: 'cierre_solicitud',
}

type Plantilla = { name: string; language: string; status: string; category: string }

/** El reemplazo cuenta solo si Meta lo aprobó y lo dejó como utilidad (si lo pasó a marketing, no sirve). */
function reemplazoListo(p: Plantilla): boolean {
  return p.status === 'APPROVED' && p.category === 'UTILITY'
}

function clave(name: string, language: string): string {
  return `${name}|${language}`
}

/** Nombre a usar: el reemplazo si está aprobado en el mismo idioma, si no el original. */
export function resolverVigente(name: string, language: string, plantillas: Plantilla[]): string {
  const reemplazo = REEMPLAZOS_UTILIDAD[name]
  if (!reemplazo) return name
  const aprobado = plantillas.some((p) => p.name === reemplazo && p.language === language && reemplazoListo(p))
  return aprobado ? reemplazo : name
}

/** Saca de la lista las plantillas de marketing cuyo reemplazo ya está aprobado. */
export function sinReemplazadas<T extends { name: string; language: string }>(lista: T[], plantillas: Plantilla[]): T[] {
  const aprobadas = new Set(plantillas.filter(reemplazoListo).map((p) => clave(p.name, p.language)))
  return lista.filter((t) => {
    const reemplazo = REEMPLAZOS_UTILIDAD[t.name]
    return !reemplazo || !aprobadas.has(clave(reemplazo, t.language))
  })
}

async function todasLasPlantillas(): Promise<Plantilla[]> {
  return db
    .select({ name: whatsappTemplates.name, language: whatsappTemplates.language, status: whatsappTemplates.status, category: whatsappTemplates.category })
    .from(whatsappTemplates)
}

/** Igual que resolverVigente, leyendo las plantillas de la base. */
export async function plantillaVigente(name: string, language: string): Promise<string> {
  if (!REEMPLAZOS_UTILIDAD[name]) return name
  return resolverVigente(name, language, await todasLasPlantillas())
}

/** Igual que sinReemplazadas, leyendo las plantillas de la base. */
export async function ocultarReemplazadas<T extends { name: string; language: string }>(lista: T[]): Promise<T[]> {
  if (!lista.some((t) => REEMPLAZOS_UTILIDAD[t.name])) return lista
  return sinReemplazadas(lista, await todasLasPlantillas())
}

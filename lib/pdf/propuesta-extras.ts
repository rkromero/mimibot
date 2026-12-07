/**
 * Bloques de la propuesta que ayudan a cerrar: precio de reventa sugerido
 * (responde "¿a cuánto lo puedo vender?") y los tiempos reales para tener el
 * producto (la urgencia concreta, en vez de un "vence en 7 días" genérico).
 * Puro, sin DB: lo usa propuesta.template.tsx.
 */

/** Margen habitual de quien encarga a fasón al venderle al comercio. */
export const MARGEN_REVENDEDOR = 0.2
/** Lo que suele cargar el comercio al público. */
export const MARGEN_COMERCIO_MIN = 0.3
export const MARGEN_COMERCIO_MAX = 0.5
export const IVA = 0.21

export type PrecioReventa = {
  /** Lo que le cuesta cada alfajor, con IVA */
  costoConIva: number
  /** A cuánto se lo vende al comercio (+20%) */
  alComercio: number
  /** Precio al público, rango (+30% a +50% sobre lo anterior) */
  alPublicoMin: number
  alPublicoMax: number
}

/** Redondea hacia arriba a la decena: precios de góndola, sin centavos. */
function aDecena(n: number): number {
  return Math.ceil(n / 10) * 10
}

export function calcularPrecioReventa(precioUnitNeto: number): PrecioReventa | null {
  if (!Number.isFinite(precioUnitNeto) || precioUnitNeto <= 0) return null
  const costoConIva = precioUnitNeto * (1 + IVA)
  const alComercio = costoConIva * (1 + MARGEN_REVENDEDOR)
  return {
    costoConIva: Math.round(costoConIva),
    alComercio: aDecena(alComercio),
    alPublicoMin: aDecena(alComercio * (1 + MARGEN_COMERCIO_MIN)),
    alPublicoMax: aDecena(alComercio * (1 + MARGEN_COMERCIO_MAX)),
  }
}

export type PasoTiempo = { titulo: string; plazo: string }

/** Plazos que el cliente tiene que contar desde hoy para tener su producto. */
export function tiemposPropuesta(packaging: 'cristal' | 'personalizado'): PasoTiempo[] {
  const pasos: PasoTiempo[] = [
    { titulo: 'RNPA de tu marca (si no lo tenés)', plazo: 'aprox. 30 días' },
  ]
  if (packaging === 'personalizado') {
    pasos.push({ titulo: 'Bobina impresa con tu marca', plazo: '30 a 40 días' })
  }
  pasos.push({ titulo: 'Producción, desde la seña del 50%', plazo: '72 hs hábiles' })
  return pasos
}

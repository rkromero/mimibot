/** "$ 850 mil", "$ 4,8 M": para tarjetas y encabezados, donde no entra el número entero. */
export function montoCorto(monto: number): string {
  if (monto >= 1_000_000) {
    const m = monto / 1_000_000
    return `$ ${m.toLocaleString('es-AR', { maximumFractionDigits: m >= 100 ? 0 : 1 })} M`
  }
  if (monto >= 1_000) return `$ ${Math.round(monto / 1_000).toLocaleString('es-AR')} mil`
  return `$ ${Math.round(monto).toLocaleString('es-AR')}`
}

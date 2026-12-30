/** Primer día con el origen de los leads guardado: antes de esta fecha el informe no cuenta nada. */
export const FUENTES_DESDE = '2026-12-31'

export const noAntesDeFuentes = (dia: string) => (dia < FUENTES_DESDE ? FUENTES_DESDE : dia)

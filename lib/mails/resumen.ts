/** Cómo se cuentan y se filtran los mails de una persona en su ficha. Puro: lo usa la pantalla. */

export type EnvioResumible = { estado: string; abiertoAt: Date | string | null; clicAt: Date | string | null }

export type GrupoMail = 'clic' | 'abierto' | 'sin_abrir' | 'por_salir' | 'problema'
export type FiltroMail = 'todos' | 'abiertos' | 'sin_abrir' | 'clic' | 'por_salir' | 'problema'

/** Lo más lejos que llegó el mail. */
export function grupoDe(e: EnvioResumible): GrupoMail {
  if (e.estado === 'pendiente') return 'por_salir'
  if (e.estado !== 'enviado' && e.estado !== 'entregado') return 'problema'
  if (e.clicAt) return 'clic'
  return e.abiertoAt ? 'abierto' : 'sin_abrir'
}

export function pasaFiltro(e: EnvioResumible, f: FiltroMail): boolean {
  const g = grupoDe(e)
  // Quien tocó un enlace también lo abrió
  return f === 'todos' || f === g || (f === 'abiertos' && (g === 'abierto' || g === 'clic'))
}

const FILTROS: [FiltroMail, string][] = [
  ['todos', 'Todos'], ['abiertos', 'Abiertos'], ['sin_abrir', 'Sin abrir'], ['clic', 'Tocó enlace'],
  ['por_salir', 'Por salir'], ['problema', 'Con problemas'],
]

/** Los filtros con su cantidad. Los dos últimos solo aparecen si hay alguno. */
export function filtrosDe(envios: EnvioResumible[]) {
  return FILTROS
    .map(([id, texto]) => ({ id, texto, n: envios.filter((e) => pasaFiltro(e, id)).length }))
    .filter((f) => f.n > 0 || (f.id !== 'por_salir' && f.id !== 'problema'))
}

/** Los tres números del resumen: los que salieron, los abiertos y los que tuvieron clic. */
export function numerosDe(envios: EnvioResumible[]) {
  const n = (...g: GrupoMail[]) => envios.filter((e) => g.includes(grupoDe(e))).length
  return { enviados: n('clic', 'abierto', 'sin_abrir'), abiertos: n('clic', 'abierto'), clics: n('clic') }
}

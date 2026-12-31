import { cn } from '@/lib/utils'

type Envio = { estado: string; abiertoAt: Date | string | null; clicAt: Date | string | null; motivo?: string | null }

const GRIS = 'bg-muted text-muted-foreground'
const ROJO = 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
const POR_ESTADO: Record<string, [string, string]> = {
  pendiente: ['Por salir', 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'],
  enviado: ['Enviado', 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'],
  entregado: ['Entregado, sin abrir', 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'],
  rebotado: ['Rebotó', ROJO],
  spam: ['Marcado como spam', ROJO],
  fallido: ['No salió', ROJO],
  omitido: ['No se mandó', GRIS],
  cancelado: ['Cancelado', GRIS],
}

/** Una sola etiqueta con lo más lejos que llegó el mail. */
export default function EstadoEnvio({ e }: { e: Envio }) {
  const salio = e.estado === 'enviado' || e.estado === 'entregado'
  const [texto, clase] = salio && e.clicAt
    ? ['Tocó un enlace', 'bg-green-600 text-white']
    : salio && e.abiertoAt
      ? ['Abierto', 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300']
      : (POR_ESTADO[e.estado] ?? [e.estado, GRIS])
  return <span title={e.motivo ?? undefined} className={cn('inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[12.65px] font-medium', clase)}>{texto}</span>
}

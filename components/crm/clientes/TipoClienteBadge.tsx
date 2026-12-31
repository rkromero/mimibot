import { cn } from '@/lib/utils'
import type { TipoCliente } from '@/lib/clientes/tipo'

const ESTILOS: Record<TipoCliente, { texto: string; clase: string; titulo: string }> = {
  prospecto: {
    texto: 'Prospecto',
    clase: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
    titulo: 'Solo tiene muestras: pasa a cliente con su primer pedido de venta',
  },
  cliente: {
    texto: 'Cliente',
    clase: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
    titulo: 'Cliente',
  },
}

export default function TipoClienteBadge({ tipo, className }: { tipo: TipoCliente; className?: string }) {
  const e = ESTILOS[tipo]
  return (
    <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', e.clase, className)} title={e.titulo}>
      {e.texto}
    </span>
  )
}

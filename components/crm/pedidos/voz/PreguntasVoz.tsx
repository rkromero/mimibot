'use client'

import { AlertTriangle, X } from 'lucide-react'
import type { CandidatoProducto, ClienteRef, ItemBorrador } from '@/lib/pedidos/voz/tipos'

type Props = {
  clienteCandidatos: ClienteRef[]
  onElegirCliente: (c: ClienteRef) => void
  pendientes: ItemBorrador[]
  onElegirProducto: (idx: number, p: CandidatoProducto) => void
  onDescartar: (idx: number) => void
  dudas: string[]
  onCerrarDudas: () => void
}

function formatMoney(n: number) {
  return `$${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
}

/**
 * Lo que el dictado no dejó claro: qué cliente (si hubo varias coincidencias),
 * qué producto (blanco/negro, peso…) y otras dudas. Se resuelve tocando una
 * opción o corrigiendo por voz.
 */
export default function PreguntasVoz({
  clienteCandidatos, onElegirCliente, pendientes, onElegirProducto, onDescartar, dudas, onCerrarDudas,
}: Props) {
  if (clienteCandidatos.length === 0 && pendientes.length === 0 && dudas.length === 0) return null

  return (
    <div className="px-4 py-2.5 border-b border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 shrink-0 space-y-2.5 max-h-[45vh] overflow-y-auto">
      {clienteCandidatos.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">¿Para qué cliente?</p>
          <div className="flex flex-wrap gap-1.5">
            {clienteCandidatos.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onElegirCliente(c)}
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-card text-sm"
              >
                {c.nombre}
              </button>
            ))}
          </div>
        </div>
      )}

      {pendientes.map((it, idx) => (
        <div key={`${it.textoOriginal}-${idx}`} className="space-y-1.5">
          <div className="flex items-start gap-2">
            <p className="flex-1 text-xs text-amber-900 dark:text-amber-200">
              <span className="font-semibold">{it.cantidad > 0 ? `${it.cantidad} × ` : ''}&ldquo;{it.textoOriginal}&rdquo;</span>
              {it.pregunta ? ` — ${it.pregunta}` : ''}
              {it.precioDictado && it.precioUnitario != null ? ` (a ${formatMoney(it.precioUnitario)} c/u)` : ''}
            </p>
            <button
              type="button"
              onClick={() => onDescartar(idx)}
              className="p-0.5 text-amber-700 dark:text-amber-300"
              aria-label="Descartar este ítem"
              title="Descartar"
            >
              <X size={14} />
            </button>
          </div>
          {it.candidatos.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {it.candidatos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onElegirProducto(idx, p)}
                  className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-card text-sm text-left"
                >
                  {p.nombre}
                  <span className="text-xs text-muted-foreground"> · {p.marca} · {formatMoney(p.precio)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
              Agregalo a mano desde &ldquo;Agregar producto&rdquo; o corregilo por voz.
            </p>
          )}
        </div>
      ))}

      {dudas.length > 0 && (
        <div className="flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
          <ul className="flex-1 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
            {dudas.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
          <button type="button" onClick={onCerrarDudas} className="p-0.5 text-amber-700 dark:text-amber-300" aria-label="Ocultar">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}

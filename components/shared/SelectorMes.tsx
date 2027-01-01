'use client'

import { useEffect, useRef, useState } from 'react'
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { todayStrAR } from '@/lib/dates'
import { MESES_CORTOS, esMes, etiquetaPeriodo, sumarMeses } from '@/lib/gastos/periodo'

type Props = {
  /** 'YYYY-MM' o una ventana móvil ('ultimos-30'): en ese caso no hay mes marcado */
  value: string
  onChange: (mes: string) => void
}

const flechaClass = cn(
  'flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] rounded-md',
  'text-muted-foreground hover:text-foreground hover:bg-accent transition-colors',
  'disabled:opacity-40 disabled:pointer-events-none',
)

/** Mes con flechas para ir de a uno y un panel con el año arriba y los 12 meses a la vista. */
export default function SelectorMes({ value, onChange }: Props) {
  const mesActual = todayStrAR().slice(0, 7)
  const valorEsMes = esMes(value)
  const [abierto, setAbierto] = useState(false)
  const [anio, setAnio] = useState(Number(mesActual.slice(0, 4)))
  const ref = useRef<HTMLDivElement>(null)
  const botonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!abierto) return
    function onPointerDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setAbierto(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setAbierto(false)
      botonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [abierto])

  function alternar() {
    setAnio(Number((valorEsMes ? value : mesActual).slice(0, 4)))
    setAbierto((a) => !a)
  }

  function elegir(mes: string) {
    onChange(mes)
    setAbierto(false)
    botonRef.current?.focus()
  }

  return (
    <div ref={ref} className="relative flex items-center rounded-md border border-border bg-background">
      <button
        type="button"
        onClick={() => onChange(sumarMeses(value, -1))}
        disabled={!valorEsMes}
        className={flechaClass}
        aria-label="Ir al mes anterior"
      >
        <ChevronLeft size={16} />
      </button>
      <button
        ref={botonRef}
        type="button"
        onClick={alternar}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        className="flex items-center justify-center gap-1.5 min-w-[150px] min-h-[44px] md:min-h-[32px] px-1 text-sm font-medium text-foreground rounded-md hover:bg-accent transition-colors"
      >
        <Calendar size={14} className="text-muted-foreground" />
        {etiquetaPeriodo(value)}
        <ChevronDown size={14} className="text-muted-foreground" />
      </button>
      <button
        type="button"
        onClick={() => onChange(sumarMeses(value, 1))}
        disabled={!valorEsMes}
        className={flechaClass}
        aria-label="Ir al mes siguiente"
      >
        <ChevronRight size={16} />
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-label="Elegir mes"
          className="absolute left-0 md:left-auto md:right-0 top-full mt-1 z-30 w-72 p-3 bg-card border border-border rounded-lg shadow-xl"
        >
          <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => setAnio((a) => a - 1)} className={flechaClass} aria-label={`Ver ${anio - 1}`}>
              <ChevronLeft size={18} />
            </button>
            <span className="text-base font-semibold text-foreground" aria-live="polite">{anio}</span>
            <button type="button" onClick={() => setAnio((a) => a + 1)} className={flechaClass} aria-label={`Ver ${anio + 1}`}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MESES_CORTOS.map((nombre, i) => {
              const mes = `${anio}-${String(i + 1).padStart(2, '0')}`
              const activo = mes === value
              return (
                <button
                  key={mes}
                  type="button"
                  onClick={() => elegir(mes)}
                  aria-label={etiquetaPeriodo(mes)}
                  aria-pressed={activo}
                  className={cn(
                    'min-h-[44px] md:min-h-[38px] rounded-md text-sm font-medium transition-colors',
                    activo ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent',
                    !activo && mes === mesActual && 'ring-1 ring-inset ring-primary text-primary',
                    !activo && mes > mesActual && 'text-muted-foreground',
                  )}
                >
                  {nombre}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

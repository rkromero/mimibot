'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/shared/ToastProvider'
import { todayStrAR } from '@/lib/dates'
import { CANALES_PAGOS, type GastoMes } from '@/lib/fuentes/gasto'

const inputCls =
  'px-3 py-2 md:py-1.5 text-base md:text-sm rounded-md border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring'

/** Cuánto se gastó por mes en Meta y Google. Se carga a mano hasta tener acceso a las cuentas publicitarias. */
export default function GastoPublicidad({ gastos }: { gastos: GastoMes[] }) {
  const [mes, setMes] = useState(todayStrAR().slice(0, 7))
  return (
    <section className="bg-card border border-border rounded-lg p-4">
      <h2 className="text-sm font-semibold text-foreground">Gasto en publicidad</h2>
      <p className="text-xs text-muted-foreground mt-0.5">
        Cargá lo gastado en cada canal para ver cuánto cuesta cada lead y cada cliente. En el mes en curso, lo gastado hasta hoy.
      </p>
      <div className="flex flex-wrap items-end gap-3 mt-3">
        <label className="text-xs text-muted-foreground">
          <span className="block mb-1">Mes</span>
          <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} className={inputCls} />
        </label>
        {CANALES_PAGOS.map((canal) => (
          <CampoGasto key={`${mes}|${canal}`} mes={mes} canal={canal} inicial={gastos.find((g) => g.mes === mes && g.canal === canal)?.monto} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground mt-3">
        Los anuncios de Meta sin parámetros en el link entran como &quot;Facebook&quot; o &quot;Instagram&quot;, y ahí no se les reparte el gasto.
      </p>
    </section>
  )
}

function CampoGasto({ mes, canal, inicial }: { mes: string; canal: string; inicial?: number }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [valor, setValor] = useState(inicial === undefined ? '' : String(Math.round(inicial)))
  const monto = Number(valor)
  const cambio = valor !== '' && monto !== Math.round(inicial ?? -1)

  const guardar = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/admin/fuentes/gasto', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mes, canal, monto }),
      })
      if (!res.ok) throw new Error()
    },
    onSuccess: () => {
      toast.success('Gasto guardado')
      void queryClient.invalidateQueries({ queryKey: ['admin-fuentes'] })
    },
    onError: () => toast.error('No se pudo guardar el gasto. Probá de nuevo.'),
  })

  return (
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (cambio) guardar.mutate() }}>
      <label className="text-xs text-muted-foreground">
        <span className="block mb-1">{canal} (pesos)</span>
        <input inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value.replace(/\D/g, ''))} placeholder="Sin cargar" className={`${inputCls} w-36 tabular-nums`} />
      </label>
      {cambio && (
        <button type="submit" disabled={guardar.isPending} className="px-3 py-2 md:py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          Guardar
        </button>
      )}
    </form>
  )
}

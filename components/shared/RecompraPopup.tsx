'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Repeat, X } from 'lucide-react'
import type { Session } from 'next-auth'
import { cn } from '@/lib/utils'
import { todayStrAR } from '@/lib/dates'
import { claveRecompraPopupVisto, OPCIONES_POSPONER, textoRecompra, type AvisoRecompra } from '@/lib/clientes/recompra'
import { useTurnoPopup } from '@/lib/ui/turno-popup'
import { useToast } from '@/components/shared/ToastProvider'
import LeadPanel from '@/components/lead/LeadPanel'
import CreatePedidoModal from '@/components/crm/pedidos/CreatePedidoModal'

const ROLES_CON_CLIENTES = new Set(['admin', 'gerente', 'agent', 'vendedor', 'rtv'])
const REVISAR_CADA_MS = 10 * 60_000

const botonCls = 'inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3 text-sm font-medium rounded-md transition-colors'

/**
 * "A este cliente le toca volver a pedir": le sale al vendedor asignado una
 * vez por día, al entrar o con el sistema abierto cuando cambia el día. El
 * cliente sigue en la lista hasta que se le carga un pedido o se pospone.
 */
export default function RecompraPopup({ user }: { user: Session['user'] }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const habilitado = ROLES_CON_CLIENTES.has(user.role)
  const [hoy, setHoy] = useState(todayStrAR)
  const clave = claveRecompraPopupVisto(user.id, hoy)
  // Arranca como "visto" para no parpadear antes de leer localStorage
  const [visto, setVisto] = useState(true)
  const [leadAbierto, setLeadAbierto] = useState<string | null>(null)
  const [pedidoPara, setPedidoPara] = useState<string | null>(null)

  useEffect(() => {
    if (!habilitado) return
    try {
      setVisto(localStorage.getItem(clave) === '1')
    } catch {
      setVisto(false)
    }
  }, [habilitado, clave])

  useEffect(() => {
    const t = setInterval(() => setHoy(todayStrAR()), REVISAR_CADA_MS)
    return () => clearInterval(t)
  }, [])

  const { data: items = [] } = useQuery<AvisoRecompra[]>({
    queryKey: ['recompra', hoy],
    queryFn: async () => {
      const res = await fetch('/api/clientes/recompra')
      if (!res.ok) return []
      return (await res.json() as { data: AvisoRecompra[] }).data
    },
    enabled: habilitado && !visto,
    staleTime: 60_000,
  })

  const posponer = useMutation({
    mutationFn: async ({ clienteId, dias }: { clienteId: string; dias: number }) => {
      const res = await fetch(`/api/clientes/${clienteId}/recompra`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dias }),
      })
      if (!res.ok) throw new Error()
    },
    onSuccess: (_d, { clienteId, dias }) => {
      queryClient.setQueryData<AvisoRecompra[]>(['recompra', hoy], (prev) => prev?.filter((a) => a.clienteId !== clienteId))
      toast.info(`Listo, te avisamos de nuevo en ${dias} días.`)
    },
    onError: () => toast.error('No se pudo posponer el aviso. Probá de nuevo.'),
  })

  function cerrar() {
    try {
      localStorage.setItem(clave, '1')
    } catch {
      // Sin localStorage (modo privado): se vuelve a mostrar en la próxima carga
    }
    setVisto(true)
  }

  const ocupado = !!leadAbierto || !!pedidoPara
  const hayAviso = habilitado && !visto && items.length > 0
  const esSuTurno = useTurnoPopup('recompra', 3, hayAviso || ocupado)

  return (
    <>
      {hayAviso && esSuTurno && !ocupado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={cerrar}>
          <div
            className="w-full max-w-lg rounded-xl border border-border bg-card shadow-xl flex flex-col max-h-[85dvh]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="recompra-titulo"
          >
            <div className="flex items-start gap-3 p-5 pb-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                <Repeat size={18} />
              </span>
              <div className="flex-1 min-w-0">
                <h2 id="recompra-titulo" className="text-base font-semibold text-foreground">
                  {items.length === 1 ? 'A este cliente le toca volver a pedir' : `A ${items.length} clientes les toca volver a pedir`}
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">Según cada cuánto compra cada uno. Buen momento para escribirles.</p>
              </div>
              <button
                type="button"
                onClick={cerrar}
                className="-m-2 p-3 text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Cerrar"
              >
                <X size={16} />
              </button>
            </div>

            <ul className="flex-1 overflow-y-auto divide-y divide-border border-t border-border">
              {items.map((a) => (
                <li key={a.clienteId} className="px-5 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      href={`/crm/clientes/${a.clienteId}`}
                      onClick={() => setVisto(true)}
                      className="min-w-0 truncate text-sm font-medium text-foreground hover:underline"
                    >
                      {a.nombre}
                    </Link>
                    <span className={cn('shrink-0 text-xs font-medium', a.atraso > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400')}>
                      {a.atraso > 0 ? `${a.atraso} ${a.atraso === 1 ? 'día' : 'días'} de atraso` : 'Le toca hoy'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {textoRecompra(a)}.{a.sinVendedor && ' Sin vendedor asignado.'}
                  </p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {a.leadId && (
                      <button
                        type="button"
                        onClick={() => setLeadAbierto(a.leadId)}
                        className={cn(botonCls, 'bg-primary text-primary-foreground hover:bg-primary/90')}
                      >
                        Escribirle
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPedidoPara(a.clienteId)}
                      className={cn(botonCls, 'border border-border text-foreground hover:bg-accent')}
                    >
                      Cargar pedido
                    </button>
                    <select
                      value=""
                      disabled={posponer.isPending}
                      onChange={(e) => posponer.mutate({ clienteId: a.clienteId, dias: Number(e.target.value) })}
                      aria-label={`Posponer el aviso de ${a.nombre}`}
                      className={cn(botonCls, 'border-0 bg-transparent text-muted-foreground hover:text-foreground px-1 cursor-pointer')}
                    >
                      <option value="" disabled>Más adelante</option>
                      {OPCIONES_POSPONER.map((d) => <option key={d} value={d}>En {d} días</option>)}
                    </select>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-end p-4 border-t border-border">
              <button type="button" onClick={cerrar} className={cn(botonCls, 'border border-border text-foreground hover:bg-accent')}>
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {leadAbierto && <LeadPanel leadId={leadAbierto} user={user} onClose={() => setLeadAbierto(null)} />}
      {pedidoPara && (
        <CreatePedidoModal
          clienteId={pedidoPara}
          onClose={() => {
            setPedidoPara(null)
            void queryClient.invalidateQueries({ queryKey: ['recompra'] })
          }}
        />
      )}
    </>
  )
}

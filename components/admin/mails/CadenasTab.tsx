'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Pencil, Plus, UserPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/shared/ToastProvider'
import { ARQUETIPOS, type Arquetipo } from '@/lib/leads/arquetipo'
import type { CadenaLista } from '@/lib/mails/gestion'
import type { CandidatoCadena } from '@/lib/mails/inscripciones'
import CadenaEditor from './CadenaEditor'
import { Campo, Cargando, Interruptor, Modal, Vacio, botonPrimario, botonSecundario, inputClass, pedir, porcentaje, textoError } from './comun'

export function describirEntrada(c: Pick<CadenaLista, 'disparador' | 'arquetipos'>): string {
  const quienes = c.arquetipos.length ? c.arquetipos.map((a) => ARQUETIPOS[a as Arquetipo]?.nombre ?? a).join(' o ') : 'cualquier tipo de cliente'
  return `${c.disparador === 'compra' ? 'Arranca cuando el lead compra' : 'Arranca cuando sale la propuesta'} · ${quienes}`
}

/** Cadenas automáticas: quién entra, qué mails salen y qué día. */
export default function CadenasTab() {
  const toast = useToast()
  const qc = useQueryClient()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [editar, setEditar] = useState<CadenaLista | 'nueva' | null>(null)
  const [sumar, setSumar] = useState<CadenaLista | null>(null)
  const [cambiando, setCambiando] = useState<string | null>(null)
  const { data, isLoading, error } = useQuery<CadenaLista[]>({ queryKey: ['mails-cadenas'], queryFn: () => pedir('/api/admin/mails/cadenas') })
  const refrescar = () => qc.invalidateQueries({ queryKey: ['mails-cadenas'] })

  async function activar(c: CadenaLista, activa: boolean) {
    setCambiando(c.id)
    try {
      await pedir(`/api/admin/mails/cadenas/${c.id}`, 'PATCH', { activa })
      toast.success(activa ? 'Cadena activa: entran los leads nuevos desde ahora' : 'Cadena apagada: no salen más mails')
      await refrescar()
    } catch (err) {
      toast.error(textoError(err))
    } finally {
      setCambiando(null)
    }
  }

  if (isLoading) return <Cargando />
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-muted-foreground">Cada lead recibe una sola cadena, la de su tipo. Deja de recibirla si compra o se da de baja. Los perdidos la siguen recibiendo solo si dejaron de responder, lo dejan para más adelante o no califican.</p>
        <button type="button" className={botonPrimario} onClick={() => setEditar('nueva')}><Plus size={16} /> Nueva cadena</button>
      </div>
      {!data?.length && <Vacio titulo="No hay cadenas" texto="Armá una con Nueva cadena." />}
      {data?.map((c) => (
        <div key={c.id} className="bg-card border border-border rounded-lg">
          <div className="flex items-center gap-3 p-4">
            <button type="button" aria-expanded={abierta === c.id} onClick={() => setAbierta(abierta === c.id ? null : c.id)} className="flex-1 min-w-0 text-left">
              <span className="flex items-center gap-1.5 text-sm font-semibold">{c.nombre}<ChevronDown size={16} className={cn('text-muted-foreground transition-transform', abierta === c.id && 'rotate-180')} /></span>
              <span className="block text-xs text-muted-foreground mt-0.5">{describirEntrada(c)}</span>
              <span className="block text-xs text-muted-foreground mt-0.5">
                {c.pasos.length} mails{c.pasos.length > 0 && ` hasta el día ${c.pasos[c.pasos.length - 1]!.dia}`} · {c.leads.activa} {c.leads.activa === 1 ? 'lead' : 'leads'} recibiéndola
                {c.enviados > 0 && ` · ${c.enviados} enviados, ${porcentaje(c.abiertos, c.enviados)} abiertos`}
              </span>
            </button>
            <Interruptor etiqueta={`Activar ${c.nombre}`} activo={c.activa} disabled={cambiando === c.id} onCambio={(v) => void activar(c, v)} />
          </div>
          {abierta === c.id && (
            <div className="border-t border-border px-4 py-3">
              <ol className="divide-y divide-border">
                {c.pasos.map((p) => (
                  <li key={p.mailId} className="flex items-baseline gap-3 py-2 text-sm">
                    <span className="w-16 shrink-0 text-xs font-medium text-muted-foreground tabular-nums">Día {p.dia}</span>
                    <span className="flex-1 min-w-0">{p.asunto}</span>
                    <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{p.enviados > 0 ? `${p.enviados} enviados, ${porcentaje(p.abiertos, p.enviados)} abiertos` : ''}</span>
                  </li>
                ))}
              </ol>
              <div className="flex gap-2 mt-3 flex-wrap">
                <button type="button" className={botonSecundario} onClick={() => setEditar(c)}><Pencil size={14} /> Editar cadena</button>
                <button type="button" className={botonSecundario} onClick={() => setSumar(c)}><UserPlus size={14} /> Sumar leads actuales</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {editar && <CadenaEditor cadena={editar === 'nueva' ? null : editar} onClose={() => setEditar(null)} onGuardado={() => { setEditar(null); void refrescar() }} />}
      {sumar && <SumarLeads cadena={sumar} onClose={() => setSumar(null)} onListo={() => { setSumar(null); void refrescar() }} />}
    </div>
  )
}

function SumarLeads({ cadena, onClose, onListo }: { cadena: CadenaLista; onClose: () => void; onListo: () => void }) {
  const toast = useToast()
  const [sumando, setSumando] = useState(false)
  const [desdeDia, setDesdeDia] = useState(cadena.pasos[0]?.dia ?? 0)
  const { data } = useQuery<CandidatoCadena[]>({
    queryKey: ['mails-candidatos-cadena', cadena.id],
    queryFn: () => pedir(`/api/admin/mails/cadenas/${cadena.id}/inscribir`),
    gcTime: 0,
  })
  async function sumar() {
    setSumando(true)
    try {
      const r = await pedir<{ sumados: number }>(`/api/admin/mails/cadenas/${cadena.id}/inscribir`, 'POST', { desdeDia })
      toast.success(`${r.sumados} leads sumados a la cadena`)
      onListo()
    } catch (err) {
      toast.error(textoError(err))
      setSumando(false)
    }
  }
  return (
    <Modal titulo={`Sumar leads a ${cadena.nombre}`} onClose={onClose} ancho="md:max-w-xl" pie={
      <>
        {!cadena.activa && <span className="text-xs text-muted-foreground mr-auto">Primero activá la cadena.</span>}
        <button type="button" className={botonSecundario} onClick={onClose}>Cancelar</button>
        <button type="button" className={botonPrimario} disabled={!data?.length || !cadena.activa || sumando} onClick={() => void sumar()}>Sumar {data?.length ?? ''} leads</button>
      </>
    }>
      {!data ? <Cargando /> : data.length === 0 ? <p className="text-sm">No hay leads de antes que correspondan a esta cadena.</p> : (
        <>
          <p className="text-sm mb-3">Estos {data.length} leads ya {cadena.disparador === 'compra' ? 'compraron' : 'tenían la propuesta'} antes de activar la cadena.</p>
          <div className="mb-3">
            <Campo label="Empiezan por este mail" ayuda="Fijate que el texto sirva para alguien que ya venía de antes: el primero suele hablar de algo que pasó hoy.">
              <select className={inputClass} value={desdeDia} onChange={(e) => setDesdeDia(Number(e.target.value))}>
                {cadena.pasos.map((p) => <option key={p.mailId} value={p.dia}>{p.asunto}</option>)}
              </select>
            </Campo>
          </div>
          <ul className="divide-y divide-border text-sm">
            {data.map((c) => <li key={c.leadId} className="py-1.5 flex justify-between gap-3"><span className="truncate">{c.nombre}</span><span className="text-xs text-muted-foreground truncate">{c.email}</span></li>)}
          </ul>
        </>
      )}
    </Modal>
  )
}

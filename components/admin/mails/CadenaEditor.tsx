'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import { cn } from '@/lib/utils'
import { ARQUETIPOS, CODIGOS_ARQUETIPO } from '@/lib/leads/arquetipo'
import type { CadenaLista, MailLista } from '@/lib/mails/gestion'
import { Campo, Confirmar, Modal, botonPrimario, botonSecundario, inputClass, pedir, textoError } from './comun'

export default function CadenaEditor({ cadena, onClose, onGuardado }: { cadena: CadenaLista | null; onClose: () => void; onGuardado: () => void }) {
  const toast = useToast()
  const [nombre, setNombre] = useState(cadena?.nombre ?? '')
  const [disparador, setDisparador] = useState(cadena?.disparador ?? 'propuesta')
  const [arquetipos, setArquetipos] = useState<string[]>(cadena?.arquetipos ?? [])
  const [pasos, setPasos] = useState(() => (cadena?.pasos ?? []).map((p) => ({ mailId: p.mailId, dia: p.dia })))
  const [guardando, setGuardando] = useState(false)
  const [borrar, setBorrar] = useState(false)
  const { data: mails = [] } = useQuery<MailLista[]>({ queryKey: ['mails-plantillas'], queryFn: () => pedir('/api/admin/mails/plantillas') })
  const libres = mails.filter((m) => !pasos.some((p) => p.mailId === m.id))

  async function hacer(fn: () => Promise<unknown>, ok: string) {
    setGuardando(true)
    try {
      await fn()
      toast.success(ok)
      onGuardado()
    } catch (err) {
      toast.error(textoError(err), 8000)
      setGuardando(false)
    }
  }
  const guardar = () => hacer(
    () => pedir(`/api/admin/mails/cadenas${cadena ? `/${cadena.id}` : ''}`, cadena ? 'PUT' : 'POST', { nombre, disparador, arquetipos, pasos }),
    'Cadena guardada',
  )

  return (
    <>
      <Modal titulo={cadena ? `Editar ${cadena.nombre}` : 'Nueva cadena'} onClose={onClose} pie={
        <>
          {cadena && <button type="button" className={cn(botonSecundario, 'mr-auto text-destructive')} onClick={() => setBorrar(true)}><Trash2 size={14} /> Borrar</button>}
          <button type="button" className={botonSecundario} onClick={onClose}>Cancelar</button>
          <button type="button" className={botonPrimario} disabled={guardando || !nombre.trim()} onClick={() => void guardar()}>Guardar</button>
        </>
      }>
        <div className="space-y-5">
          <div className="grid md:grid-cols-2 gap-4">
            <Campo label="Nombre"><input className={inputClass} value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo>
            <Campo label="Arranca cuando">
              <select className={inputClass} value={disparador} onChange={(e) => setDisparador(e.target.value as 'propuesta' | 'compra')}>
                <option value="propuesta">Sale la propuesta</option>
                <option value="compra">El lead compra</option>
              </select>
            </Campo>
          </div>
          <fieldset>
            <legend className="text-xs font-medium text-muted-foreground mb-1.5">La reciben (sin marcar ninguno, todos)</legend>
            <div className="flex gap-1.5 flex-wrap">
              {CODIGOS_ARQUETIPO.map((a) => {
                const on = arquetipos.includes(a)
                return (
                  <button key={a} type="button" aria-pressed={on} onClick={() => setArquetipos(on ? arquetipos.filter((x) => x !== a) : [...arquetipos, a])}
                    className={cn('px-2.5 py-1 rounded-full text-xs border', on ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent')}>
                    {ARQUETIPOS[a].nombre}
                  </button>
                )
              })}
            </div>
          </fieldset>
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">Mails y día en que salen, contando desde que arranca</p>
            <ul className="space-y-1.5">
              {pasos.map((p, i) => (
                <li key={p.mailId} className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Día</span>
                  <input type="number" min={0} max={1095} aria-label="Día" className={cn(inputClass, '!w-20 tabular-nums')} value={p.dia}
                    onChange={(e) => setPasos(pasos.map((x, j) => (j === i ? { ...x, dia: Math.max(0, Math.trunc(Number(e.target.value))) } : x)))}
                    onBlur={() => setPasos((ps) => [...ps].sort((a, b) => a.dia - b.dia))} />
                  <span className="flex-1 min-w-0 text-sm truncate">{mails.find((m) => m.id === p.mailId)?.asunto ?? cadena?.pasos.find((x) => x.mailId === p.mailId)?.asunto}</span>
                  <button type="button" aria-label="Sacar de la cadena" onClick={() => setPasos(pasos.filter((_, j) => j !== i))} className="p-2 rounded-md text-muted-foreground hover:bg-accent"><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
            <select aria-label="Sumar un mail" className={cn(inputClass, 'mt-2')} value="" onChange={(e) => {
              if (e.target.value) setPasos([...pasos, { mailId: e.target.value, dia: pasos.length ? pasos[pasos.length - 1]!.dia + 7 : 0 }])
            }}>
              <option value="">Sumar un mail a la cadena…</option>
              {libres.map((m) => <option key={m.id} value={m.id}>{m.nombre}{m.cadenas[0] && ` (${m.cadenas[0].nombre})`}</option>)}
            </select>
          </div>
        </div>
      </Modal>
      {borrar && cadena && (
        <Confirmar titulo="Borrar cadena" boton="Borrar cadena" ocupado={guardando} onNo={() => setBorrar(false)}
          texto={`Los ${cadena.leads.activa + cadena.leads.pausada} leads que reciben ${cadena.nombre} salen de la cadena. Los mails y lo ya enviado quedan guardados.`}
          onSi={() => void hacer(() => pedir(`/api/admin/mails/cadenas/${cadena.id}`, 'DELETE'), 'Cadena borrada')} />
      )}
    </>
  )
}

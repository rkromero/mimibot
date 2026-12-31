'use client'

import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useToast } from '@/components/shared/ToastProvider'
import { cn } from '@/lib/utils'
import { ARQUETIPOS, CODIGOS_ARQUETIPO } from '@/lib/leads/arquetipo'
import type { CandidatoCampana, Excluidos, FiltrosCampana } from '@/lib/mails/campanas'
import type { MailLista } from '@/lib/mails/gestion'
import type { EstadoMails } from './ConfigTab'
import { Campo, Cargando, Modal, botonPrimario, botonSecundario, inputClass, pedir, textoError } from './comun'

type Opcion = { id: string; name: string | null }

function Chips({ titulo, opciones, valor, onCambio }: { titulo: string; opciones: Array<[string, string]>; valor: string[]; onCambio: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="text-xs font-medium text-muted-foreground mb-1.5">{titulo}</legend>
      <div className="flex gap-1.5 flex-wrap">
        {opciones.map(([id, nombre]) => {
          const on = valor.includes(id)
          return <button key={id} type="button" aria-pressed={on} onClick={() => onCambio(on ? valor.filter((x) => x !== id) : [...valor, id])} className={cn('px-2.5 py-1 rounded-full text-xs border', on ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent')}>{nombre}</button>
        })}
      </div>
    </fieldset>
  )
}

/** Armar una campaña: qué mail, a quiénes y cuándo. */
export default function NuevaCampana({ cfg, onClose, onCreada }: { cfg?: EstadoMails; onClose: () => void; onCreada: () => void }) {
  const toast = useToast()
  const [nombre, setNombre] = useState('')
  const [mailId, setMailId] = useState('')
  const [f, setF] = useState<FiltrosCampana>({ situacion: 'abiertos', etapas: [], arquetipos: [], vendedores: [], desde: null, hasta: null })
  const [sin, setSin] = useState<Set<string>>(new Set())
  const [cuando, setCuando] = useState('')
  const [creando, setCreando] = useState(false)

  const { data: mails = [] } = useQuery<MailLista[]>({ queryKey: ['mails-plantillas'], queryFn: () => pedir('/api/admin/mails/plantillas') })
  const { data: etapas = [] } = useQuery<Opcion[]>({ queryKey: ['stages'], queryFn: () => pedir('/api/stages') })
  const { data: usuarios = [] } = useQuery<Opcion[]>({ queryKey: ['agents'], queryFn: () => pedir('/api/users?role=agent,vendedor,rtv,admin') })
  const { data, isFetching } = useQuery<{ candidatos: CandidatoCampana[]; excluidos: Excluidos }>({
    queryKey: ['mails-candidatos', f, mailId],
    queryFn: () => pedir('/api/admin/mails/campanas/candidatos', 'POST', { filtros: f, mailId: mailId || null }),
    placeholderData: keepPreviousData,
  })
  const elegidos = (data?.candidatos ?? []).filter((c) => !sin.has(c.leadId))
  const cuantos = `${elegidos.length} ${elegidos.length === 1 ? 'lead' : 'leads'}`
  const x = data?.excluidos
  const afuera = x ? [[x.sinMail, 'sin mail'], [x.repetidos, 'con mail repetido'], [x.yaRecibieron, 'ya lo recibieron'], [x.baja, 'de baja o con mail que rebota']].filter(([n]) => n) : []
  const dias = cfg ? Math.ceil(elegidos.length / cfg.topeDiario) : 1

  async function crear() {
    setCreando(true)
    try {
      const r = await pedir<{ total: number }>('/api/admin/mails/campanas', 'POST', {
        nombre, mailId, filtros: f, leadIds: elegidos.map((c) => c.leadId), programadaAt: cuando ? new Date(cuando).toISOString() : null,
      })
      toast.success(`Campaña creada para ${r.total} leads`)
      onCreada()
    } catch (err) {
      toast.error(textoError(err), 8000)
      setCreando(false)
    }
  }

  return (
    <Modal titulo="Nueva campaña" onClose={onClose} pie={
      <>
        <span className="text-xs text-muted-foreground mr-auto">
          {cfg && !cfg.activo ? 'Los envíos están apagados: queda en espera hasta que los actives.' : dias > 1 ? `Con el máximo de ${cfg!.topeDiario} por día, tarda unos ${dias} días.` : ''}
        </span>
        <button type="button" className={botonSecundario} onClick={onClose}>Cancelar</button>
        <button type="button" className={botonPrimario} disabled={creando || isFetching || !nombre.trim() || !mailId || elegidos.length === 0} onClick={() => void crear()}>
          {cuando ? 'Programar' : 'Mandar'} a {cuantos}
        </button>
      </>
    }>
      <div className="space-y-5">
        <div className="grid md:grid-cols-2 gap-4">
          <Campo label="Nombre de la campaña"><input className={inputClass} placeholder="Promo de marzo" value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo>
          <Campo label="Cuándo sale" ayuda="Vacío: sale ahora, dentro del horario configurado."><input type="datetime-local" className={inputClass} value={cuando} onChange={(e) => setCuando(e.target.value)} /></Campo>
        </div>
        <Campo label="Mail" ayuda="Si necesitás uno nuevo, creálo antes en la pestaña Mails.">
          <select className={inputClass} value={mailId} onChange={(e) => setMailId(e.target.value)}>
            <option value="">Elegir un mail…</option>
            {mails.map((m) => <option key={m.id} value={m.id}>{m.nombre}{m.cadenas[0] && ` (${m.cadenas[0].nombre})`}</option>)}
          </select>
        </Campo>
        <div className="grid md:grid-cols-3 gap-4">
          <Campo label="Leads">
            <select className={inputClass} value={f.situacion} onChange={(e) => setF({ ...f, situacion: e.target.value as FiltrosCampana['situacion'] })}>
              <option value="abiertos">Abiertos</option><option value="ganados">Ganados</option><option value="perdidos">Perdidos</option><option value="todos">Todos</option>
            </select>
          </Campo>
          <Campo label="Entraron desde"><input type="date" className={inputClass} value={f.desde ?? ''} onChange={(e) => setF({ ...f, desde: e.target.value || null })} /></Campo>
          <Campo label="Hasta"><input type="date" className={inputClass} value={f.hasta ?? ''} onChange={(e) => setF({ ...f, hasta: e.target.value || null })} /></Campo>
        </div>
        <Chips titulo="Etapa (sin marcar, todas)" opciones={etapas.map((s) => [s.id, s.name ?? ''])} valor={f.etapas} onCambio={(v) => setF({ ...f, etapas: v })} />
        <Chips titulo="Tipo de cliente (sin marcar, todos)" opciones={CODIGOS_ARQUETIPO.map((a) => [a, ARQUETIPOS[a].nombre])} valor={f.arquetipos} onCambio={(v) => setF({ ...f, arquetipos: v as FiltrosCampana['arquetipos'] })} />
        {usuarios.length > 1 && <Chips titulo="Vendedor (sin marcar, todos)" opciones={usuarios.map((u) => [u.id, u.name ?? ''])} valor={f.vendedores} onCambio={(v) => setF({ ...f, vendedores: v })} />}
        <div>
          <p className="text-sm font-medium">{elegidos.length === 1 ? 'Lo recibe' : 'Lo reciben'} {cuantos}</p>
          {afuera.length > 0 && <p className="text-xs text-muted-foreground mt-0.5">Quedan afuera: {afuera.map(([n, t]) => `${n} ${t}`).join(', ')}.</p>}
          {!data ? <Cargando /> : (
            <ul className="mt-2 max-h-64 overflow-y-auto border border-border rounded-md divide-y divide-border">
              {data.candidatos.map((c) => (
                <li key={c.leadId}>
                  <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-accent/40">
                    <input type="checkbox" checked={!sin.has(c.leadId)} onChange={() => setSin((s) => { const n = new Set(s); if (!n.delete(c.leadId)) n.add(c.leadId); return n })} />
                    <span className="flex-1 min-w-0 truncate">{c.nombre}{c.empresa && <span className="text-muted-foreground"> · {c.empresa}</span>}</span>
                    <span className="text-xs text-muted-foreground whitespace-nowrap hidden md:inline">{c.arquetipo} · {c.etapa}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}

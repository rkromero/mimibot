'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Plus } from 'lucide-react'
import type { MailLista } from '@/lib/mails/gestion'
import MailEditor from './MailEditor'
import { Cargando, Vacio, botonPrimario, botonSecundario, inputClass, pedir, porcentaje, thClass } from './comun'

type Abierto = { id: string | null; copiarDe?: string }

/** Todos los mails escritos, para editar, copiar o crear. */
export default function PlantillasTab() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [cadena, setCadena] = useState('')
  const [abierto, setAbierto] = useState<Abierto | null>(null)
  const { data, isLoading } = useQuery<MailLista[]>({ queryKey: ['mails-plantillas'], queryFn: () => pedir('/api/admin/mails/plantillas') })
  const cadenas = [...new Map((data ?? []).flatMap((m) => m.cadenas.map((c) => [c.id, c.nombre] as const)))]
  const dia = (m: MailLista) => m.cadenas.find((c) => c.id === cadena)?.dia ?? 0
  const lista = (data ?? [])
    .filter((m) => `${m.nombre} ${m.asunto}`.toLowerCase().includes(q.toLowerCase()))
    .filter((m) => !cadena || (cadena === 'sueltos' ? m.cadenas.length === 0 : m.cadenas.some((c) => c.id === cadena)))
    .sort((a, b) => dia(a) - dia(b))

  return (
    <div className="space-y-3">
      <div className="flex gap-2 flex-wrap">
        <input className={`${inputClass} flex-1 min-w-[180px]`} placeholder="Buscar un mail" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Cadena" className={`${inputClass} !w-auto max-w-full`} value={cadena} onChange={(e) => setCadena(e.target.value)}>
          <option value="">Todas las cadenas</option>
          {cadenas.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          <option value="sueltos">Fuera de cadenas</option>
        </select>
        <button type="button" className={botonPrimario} onClick={() => setAbierto({ id: null })}><Plus size={16} /> Nuevo mail</button>
      </div>
      {isLoading ? <Cargando /> : lista.length === 0 ? <Vacio titulo="No hay mails" texto="Probá con otra búsqueda o creá uno nuevo." /> : (
        <div className="bg-card border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-[12.65px] uppercase tracking-wide text-muted-foreground">
              <tr><th className={thClass}>Mail</th><th className={`${thClass} hidden md:table-cell`}>Cadena</th><th className={thClass}>Enviados</th><th className={thClass}>Abiertos</th><th className={`${thClass} hidden md:table-cell`}>Clics</th><th /></tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <button type="button" className="text-left font-medium hover:underline" onClick={() => setAbierto({ id: m.id })}>{m.nombre}</button>
                    <p className="text-xs text-muted-foreground">{m.asunto}</p>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground hidden md:table-cell">{m.cadenas.map((c) => `${c.nombre}, día ${c.dia}`).join(' · ')}</td>
                  <td className="px-4 py-2.5 tabular-nums">{m.enviados}</td>
                  <td className="px-4 py-2.5 tabular-nums">{porcentaje(m.abiertos, m.enviados)}</td>
                  <td className="px-4 py-2.5 tabular-nums hidden md:table-cell">{porcentaje(m.clics, m.enviados)}</td>
                  <td className="px-2 py-2.5"><button type="button" title="Copiar" aria-label={`Copiar ${m.nombre}`} className={`${botonSecundario} !p-2`} onClick={() => setAbierto({ id: null, copiarDe: m.id })}><Copy size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {abierto && <MailEditor {...abierto} onClose={() => setAbierto(null)} onGuardado={() => {
        setAbierto(null)
        void qc.invalidateQueries({ queryKey: ['mails-plantillas'] })
        void qc.invalidateQueries({ queryKey: ['mails-cadenas'] })
      }} />}
    </div>
  )
}

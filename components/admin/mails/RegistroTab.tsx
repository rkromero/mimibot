'use client'

import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { formatFechaHoraAR } from '@/lib/dates'
import type { EnvioRegistro } from '@/lib/mails/registro'
import EstadoEnvio from './EstadoEnvio'
import VerMail from './VerMail'
import { Cargando, Vacio, botonSecundario, inputClass, pedir, thClass } from './comun'

const ESTADOS = [
  ['todos', 'Todos'], ['sin_abrir', 'Enviados sin abrir'], ['abierto', 'Abiertos'], ['clic', 'Tocaron un enlace'],
  ['pendiente', 'Por salir'], ['problema', 'Con problemas'],
]

/** Todos los mails, uno por fila. Con `campanaId` muestra solo los de esa campaña. */
export default function RegistroTab({ campanaId, onLead }: { campanaId?: string; onLead: (leadId: string) => void }) {
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState('todos')
  const [pagina, setPagina] = useState(1)
  const [ver, setVer] = useState<string | null>(null)
  const params = new URLSearchParams({ q, estado, pagina: String(pagina), ...(campanaId ? { campanaId } : {}) })
  const { data, isLoading } = useQuery<{ envios: EnvioRegistro[]; total: number; porPagina: number }>({
    queryKey: ['mails-registro', params.toString()],
    queryFn: () => pedir(`/api/admin/mails/registro?${params}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
  const paginas = data ? Math.ceil(data.total / data.porPagina) : 1

  return (
    <div className="space-y-3">
      <div className="flex gap-2 flex-wrap">
        <input className={`${inputClass} flex-1 min-w-[200px]`} placeholder="Buscar por lead, mail o asunto" value={q} onChange={(e) => { setQ(e.target.value); setPagina(1) }} />
        <select aria-label="Estado" className={`${inputClass} !w-auto`} value={estado} onChange={(e) => { setEstado(e.target.value); setPagina(1) }}>
          {ESTADOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {isLoading ? <Cargando /> : !data?.envios.length ? (
        <Vacio titulo="No hay mails para mostrar" texto="Acá queda cada mail que sale, a quién, cuándo y si lo abrió." />
      ) : (
        <div className="bg-card border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-[12.65px] uppercase tracking-wide text-muted-foreground">
              <tr><th className={thClass}>Lead</th><th className={thClass}>Mail</th><th className={`${thClass} hidden md:table-cell`}>Cuándo</th><th className={thClass}>Estado</th></tr>
            </thead>
            <tbody>
              {data.envios.map((e) => (
                <tr key={e.id} className="border-t border-border align-top">
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={() => onLead(e.leadId)} className="font-medium text-left hover:underline">{e.nombre}</button>
                    <p className="text-xs text-muted-foreground break-words [overflow-wrap:anywhere]">{e.email}</p>
                  </td>
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={() => setVer(e.id)} className="text-left hover:underline">{e.asunto}</button>
                    <p className="text-xs text-muted-foreground">{e.campana ? `Campaña: ${e.campana}` : e.cadena ? `${e.cadena}, día ${e.dia}` : 'Mandado a mano'}</p>
                    <p className="text-xs text-muted-foreground md:hidden">{formatFechaHoraAR(e.enviadoAt ?? e.programadoAt)}</p>
                  </td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap hidden md:table-cell">{formatFechaHoraAR(e.enviadoAt ?? e.programadoAt)}</td>
                  <td className="px-4 py-2.5">
                    <EstadoEnvio e={e} />
                    {e.abiertoAt && <p className="text-xs text-muted-foreground mt-1">{formatFechaHoraAR(e.abiertoAt)}{e.aperturas > 1 && `, ${e.aperturas} veces`}</p>}
                    {!e.abiertoAt && e.motivo && <p className="text-xs text-muted-foreground mt-1 max-w-[220px]">{e.motivo}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {paginas > 1 && (
        <div className="flex items-center justify-between text-sm">
          <button type="button" className={botonSecundario} disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
          <span className="text-muted-foreground">{pagina} de {paginas}</span>
          <button type="button" className={botonSecundario} disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
        </div>
      )}
      {ver && <VerMail envioId={ver} onClose={() => setVer(null)} />}
    </div>
  )
}

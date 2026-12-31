'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import { formatFechaHoraAR } from '@/lib/dates'
import type { listarCampanas } from '@/lib/mails/campanas'
import type { EstadoMails } from './ConfigTab'
import NuevaCampana from './NuevaCampana'
import RegistroTab from './RegistroTab'
import { Cargando, Confirmar, Modal, Vacio, botonPrimario, botonSecundario, pedir, porcentaje, textoError, thClass } from './comun'

type Campana = Awaited<ReturnType<typeof listarCampanas>>[number]

const estado = (c: Campana) =>
  c.canceladaAt ? 'Cancelada'
    : c.pendientes === 0 ? 'Terminada'
    : new Date(c.programadaAt) > new Date() ? 'Programada'
    : c.enviados > 0 ? 'Saliendo' : 'Por salir'

/** Campañas puntuales: un mail a un grupo elegido, ahora o en una fecha. */
export default function CampanasTab({ cfg, onLead }: { cfg?: EstadoMails; onLead: (leadId: string) => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [nueva, setNueva] = useState(false)
  const [ver, setVer] = useState<Campana | null>(null)
  const [cancelar, setCancelar] = useState(false)
  const { data, isLoading } = useQuery<Campana[]>({ queryKey: ['mails-campanas'], queryFn: () => pedir('/api/admin/mails/campanas'), refetchInterval: 20_000 })
  const refrescar = () => qc.invalidateQueries({ queryKey: ['mails-campanas'] })

  async function cancelarla() {
    try {
      const r = await pedir<{ cancelados: number }>(`/api/admin/mails/campanas/${ver!.id}`, 'DELETE')
      toast.success(`Campaña cancelada: ${r.cancelados} mails no salen`)
      setVer(null)
    } catch (err) {
      toast.error(textoError(err))
    }
    setCancelar(false)
    void refrescar()
    void qc.invalidateQueries({ queryKey: ['mails-registro'] })
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-muted-foreground">Un mail a un grupo de leads, una sola vez.</p>
        <button type="button" className={botonPrimario} onClick={() => setNueva(true)}><Plus size={16} /> Nueva campaña</button>
      </div>
      {isLoading ? <Cargando /> : !data?.length ? <Vacio titulo="Todavía no hay campañas" texto="Elegís el mail, a quiénes y cuándo sale." /> : (
        <div className="bg-card border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-[12.65px] uppercase tracking-wide text-muted-foreground">
              <tr><th className={thClass}>Campaña</th><th className={`${thClass} hidden md:table-cell`}>Sale</th><th className={thClass}>Enviados</th><th className={thClass}>Abiertos</th><th className={`${thClass} hidden md:table-cell`}>Clics</th><th className={thClass}>Estado</th></tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <td className="px-4 py-2.5"><button type="button" className="font-medium text-left hover:underline" onClick={() => setVer(c)}>{c.nombre}</button><p className="text-xs text-muted-foreground">{c.asunto}</p></td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap hidden md:table-cell">{formatFechaHoraAR(c.programadaAt)}</td>
                  <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">{c.enviados} de {c.total}</td>
                  <td className="px-4 py-2.5 tabular-nums">{porcentaje(c.abiertos, c.enviados)}</td>
                  <td className="px-4 py-2.5 tabular-nums hidden md:table-cell">{porcentaje(c.clics, c.enviados)}</td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap">{estado(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nueva && <NuevaCampana cfg={cfg} onClose={() => setNueva(false)} onCreada={() => { setNueva(false); void refrescar() }} />}
      {ver && (
        <Modal titulo={ver.nombre} onClose={() => setVer(null)} ancho="md:max-w-4xl" pie={ver.pendientes > 0 && !ver.canceladaAt
          ? <button type="button" className={`${botonSecundario} text-destructive`} onClick={() => setCancelar(true)}>Cancelar lo que falta ({ver.pendientes})</button> : undefined}>
          <RegistroTab campanaId={ver.id} onLead={(id) => { setVer(null); onLead(id) }} />
        </Modal>
      )}
      {cancelar && ver && <Confirmar titulo="Cancelar campaña" boton="Cancelar campaña" texto={`Los ${ver.pendientes} mails que todavía no salieron no se mandan.`} onNo={() => setCancelar(false)} onSi={() => void cancelarla()} />}
    </div>
  )
}

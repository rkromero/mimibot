'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import EstadoEnvio from '@/components/admin/mails/EstadoEnvio'
import VerMail from '@/components/admin/mails/VerMail'
import { pedir, textoError } from '@/components/admin/mails/comun'
import { useToast } from '@/components/shared/ToastProvider'
import { formatFechaHoraAR } from '@/lib/dates'
import type { MailsDelLead } from '@/lib/mails/registro'

type Opcion = { id: string; nombre: string }
type Datos = MailsDelLead & { activo: boolean; opciones?: { cadenas: Opcion[]; mails: Opcion[] } }

const BAJA: Record<string, string> = {
  baja: 'Pidió no recibir más mails.', rebote: 'Su dirección rebotó: no se le mandan más mails.', spam: 'Marcó un mail como spam: no se le mandan más.',
}
const enlace = 'text-xs font-medium text-primary hover:underline disabled:opacity-50'

/** Mails del lead: su cadena, el próximo, y cada mail que se le mandó con si lo abrió. `tarjeta`: como sección de la ficha del cliente. */
export default function MailsLead({ leadId, tarjeta }: { leadId: string; tarjeta?: boolean }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [ver, setVer] = useState<string | null>(null)
  const [elegir, setElegir] = useState<'mail' | 'cadena' | null>(null)
  const [elegido, setElegido] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const { data } = useQuery<Datos>({
    queryKey: ['lead-mails', leadId, !!elegir],
    queryFn: () => pedir(`/api/leads/${leadId}/mails${elegir ? '?opciones=1' : ''}`),
    placeholderData: (previo) => previo,
    refetchInterval: 60_000,
  })
  const abrir = (v: typeof elegir) => { setElegir(v); setElegido('') }
  if (!data) return null
  const { cadena, envios } = data
  const vigente = cadena?.estado === 'activa' || cadena?.estado === 'pausada'
  const puede = !!data.email && !data.baja

  async function accion(cuerpo: object, ok: string) {
    setOcupado(true)
    try {
      await pedir(`/api/leads/${leadId}/mails`, 'POST', cuerpo)
      toast.success(ok)
      abrir(null)
      await qc.invalidateQueries({ queryKey: ['lead-mails', leadId] })
    } catch (err) {
      toast.error(textoError(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className={tarjeta ? 'bg-card border border-border rounded-lg py-4' : 'mb-4'}>
      {tarjeta
        ? <h2 className="px-4 mb-3 text-sm font-semibold text-foreground">Mails</h2>
        : <div className="px-4 py-1.5"><span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Mails</span></div>}
      <div className="px-4 space-y-2.5">
        {!data.email && <p className="text-xs text-muted-foreground">Este lead no tiene mail cargado.</p>}
        {data.baja && <p className="text-xs text-destructive">{BAJA[data.baja] ?? 'No recibe más mails.'}</p>}
        {vigente && cadena && (
          <div className="rounded-md border border-border p-2.5">
            <p className="text-xs font-medium">{cadena.nombre}: {cadena.enviados} de {cadena.pasos} enviados{cadena.estado === 'pausada' && ', en pausa'}</p>
            {cadena.proximo && cadena.estado === 'activa' && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Próximo: {cadena.proximo.nombre}, {!data.activo ? 'cuando se activen los envíos' : new Date(cadena.proximo.desde) > new Date() ? formatFechaHoraAR(cadena.proximo.desde) : 'en el próximo horario de envío'}
              </p>
            )}
            <div className="flex gap-3 mt-1.5">
              {cadena.estado === 'activa'
                ? <button type="button" className={enlace} disabled={ocupado} onClick={() => void accion({ accion: 'pausar' }, 'Cadena en pausa para este lead')}>Pausar</button>
                : <button type="button" className={enlace} disabled={ocupado} onClick={() => void accion({ accion: 'reanudar' }, 'Cadena retomada')}>Retomar</button>}
              <button type="button" className={enlace} disabled={ocupado} onClick={() => void accion({ accion: 'sacar' }, 'El lead salió de la cadena')}>Sacar de la cadena</button>
            </div>
          </div>
        )}
        {!vigente && cadena && <p className="text-xs text-muted-foreground">{cadena.nombre}: {cadena.estado === 'terminada' ? 'recibió toda la cadena' : `salió de la cadena${cadena.motivo ? ` (${cadena.motivo.toLowerCase()})` : ''}`}.</p>}

        {envios.map((e) => (
          <div key={e.id} className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <button type="button" onClick={() => setVer(e.id)} className="text-xs text-foreground text-left hover:underline">{e.asunto}</button>
              <p className="text-xs text-muted-foreground">
                {e.enviadoAt ? formatFechaHoraAR(e.enviadoAt) : e.estado === 'pendiente' ? 'Todavía no salió' : e.motivo}
                {e.abiertoAt && `. Abierto ${formatFechaHoraAR(e.abiertoAt)}`}{e.aperturas > 1 && ` (${e.aperturas} veces)`}
              </p>
            </div>
            <EstadoEnvio e={e} />
          </div>
        ))}
        {data.email && envios.length === 0 && <p className="text-xs text-muted-foreground">Todavía no se le mandó ningún mail.</p>}
        {data.total > envios.length && <p className="text-xs text-muted-foreground">Se ven los últimos {envios.length} de {data.total}.</p>}

        {puede && (
          <div className="flex gap-3">
            <button type="button" className={enlace} aria-expanded={elegir === 'mail'} onClick={() => abrir(elegir === 'mail' ? null : 'mail')}>Mandar un mail</button>
            <button type="button" className={enlace} aria-expanded={elegir === 'cadena'} onClick={() => abrir(elegir === 'cadena' ? null : 'cadena')}>{vigente ? 'Cambiar de cadena' : 'Sumar a una cadena'}</button>
          </div>
        )}
        {elegir && data.opciones && (
          elegir === 'cadena' && data.opciones.cadenas.length === 0
            ? <p className="text-xs text-muted-foreground">No hay cadenas activas.</p>
            : (
              <div className="flex gap-2">
                <select aria-label={elegir === 'mail' ? 'Mail para mandar' : 'Cadena'} value={elegido} onChange={(ev) => setElegido(ev.target.value)}
                  className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-md border border-border bg-background">
                  <option value="">{elegir === 'mail' ? 'Elegí el mail…' : 'Elegí la cadena…'}</option>
                  {(elegir === 'mail' ? data.opciones.mails : data.opciones.cadenas).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
                </select>
                <button type="button" disabled={!elegido || ocupado} className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-primary text-primary-foreground disabled:opacity-50"
                  onClick={() => void accion(elegir === 'mail' ? { accion: 'mandar', mailId: elegido } : { accion: 'inscribir', cadenaId: elegido }, elegir === 'mail' ? 'Mail en la cola de salida' : 'Lead sumado a la cadena')}>
                  {elegir === 'mail' ? 'Mandar' : 'Sumar'}
                </button>
              </div>
            )
        )}
      </div>
      {ver && <VerMail envioId={ver} onClose={() => setVer(null)} />}
    </div>
  )
}

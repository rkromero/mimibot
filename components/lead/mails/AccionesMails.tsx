'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { pedir, textoError } from '@/components/admin/mails/comun'
import { useToast } from '@/components/shared/ToastProvider'
import { cuandoSale, useMailsLead, type DatosMails } from './comun'

const BAJA: Record<string, string> = {
  baja: 'Pidió no recibir más mails.', rebote: 'Su dirección rebotó: no se le mandan más mails.', spam: 'Marcó un mail como spam: no se le mandan más.',
}
const enlace = 'text-xs font-medium text-primary hover:underline disabled:opacity-50 max-md:min-h-[36px]'

/** La cadena de la persona y lo que se puede hacer: pausar, sacar, mandar un mail o cambiar de cadena. */
export default function AccionesMails({ leadId, data }: { leadId: string; data: DatosMails }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [elegir, setElegir] = useState<'mail' | 'cadena' | null>(null)
  const [elegido, setElegido] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const opciones = useMailsLead(elegir ? leadId : null, true).data?.opciones
  const { cadena } = data
  const vigente = cadena?.estado === 'activa' || cadena?.estado === 'pausada'
  const abrir = (v: typeof elegir) => { setElegir(v); setElegido('') }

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
    <div className="rounded-md bg-muted/60 px-3 py-2.5 space-y-1">
      {!data.email && <p className="text-xs text-muted-foreground">No tiene mail cargado.</p>}
      {data.baja && <p className="text-xs text-destructive">{BAJA[data.baja] ?? 'No recibe más mails.'}</p>}
      {vigente && cadena && (
        <>
          <p className="text-xs font-semibold">{cadena.nombre}: {cadena.enviados} de {cadena.pasos}{cadena.estado === 'pausada' && ', en pausa'}</p>
          {cadena.proximo && cadena.estado === 'activa' && (
            <p className="text-xs text-muted-foreground">Próximo: {cadena.proximo.nombre}, {cuandoSale(cadena.proximo.desde, data.activo)}</p>
          )}
        </>
      )}
      {!vigente && cadena && <p className="text-xs text-muted-foreground">{cadena.nombre}: {cadena.estado === 'terminada' ? 'recibió toda la cadena' : `salió de la cadena${cadena.motivo ? ` (${cadena.motivo.toLowerCase()})` : ''}`}.</p>}
      {!cadena && data.email && <p className="text-xs text-muted-foreground">No está en ninguna cadena.</p>}

      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {vigente && (
          <>
            {cadena?.estado === 'activa'
              ? <button type="button" className={enlace} disabled={ocupado} onClick={() => void accion({ accion: 'pausar' }, 'Cadena en pausa')}>Pausar</button>
              : <button type="button" className={enlace} disabled={ocupado} onClick={() => void accion({ accion: 'reanudar' }, 'Cadena retomada')}>Retomar</button>}
            <button type="button" className={enlace} disabled={ocupado} onClick={() => void accion({ accion: 'sacar' }, 'Salió de la cadena')}>Sacar</button>
          </>
        )}
        {data.email && !data.baja && (
          <>
            <button type="button" className={enlace} aria-expanded={elegir === 'cadena'} onClick={() => abrir(elegir === 'cadena' ? null : 'cadena')}>{vigente ? 'Cambiar de cadena' : 'Sumar a una cadena'}</button>
            <button type="button" className={enlace} aria-expanded={elegir === 'mail'} onClick={() => abrir(elegir === 'mail' ? null : 'mail')}>Mandar un mail</button>
          </>
        )}
      </div>

      {elegir && opciones && (
        elegir === 'cadena' && opciones.cadenas.length === 0
          ? <p className="text-xs text-muted-foreground">No hay cadenas activas.</p>
          : (
            <div className="flex gap-2 pt-1">
              <select aria-label={elegir === 'mail' ? 'Mail para mandar' : 'Cadena'} value={elegido} onChange={(ev) => setElegido(ev.target.value)}
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-md border border-border bg-background">
                <option value="">{elegir === 'mail' ? 'Elegí el mail…' : 'Elegí la cadena…'}</option>
                {(elegir === 'mail' ? opciones.mails : opciones.cadenas).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
              <button type="button" disabled={!elegido || ocupado} className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-primary text-primary-foreground disabled:opacity-50"
                onClick={() => void accion(elegir === 'mail' ? { accion: 'mandar', mailId: elegido } : { accion: 'inscribir', cadenaId: elegido }, elegir === 'mail' ? 'Mail en la cola de salida' : 'Sumado a la cadena')}>
                {elegir === 'mail' ? 'Mandar' : 'Sumar'}
              </button>
            </div>
          )
      )}
    </div>
  )
}

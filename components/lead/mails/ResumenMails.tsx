'use client'

import { formatFechaHoraAR } from '@/lib/dates'
import { GRUPO, cuandoSale, useMailsLead } from './comun'
import { grupoDe, numerosDe } from '@/lib/mails/resumen'

/** Resumen de los mails de una persona: siempre ocupa lo mismo. La lista se abre con `onVer`. */
export default function ResumenMails({ leadId, onVer, tarjeta }: { leadId: string; onVer: () => void; tarjeta?: boolean }) {
  const { data } = useMailsLead(leadId)
  if (!data) return null
  const n = numerosDe(data.envios)
  const ultimo = data.envios.find((e) => e.enviadoAt)
  const proximo = data.cadena?.estado === 'activa' ? data.cadena.proximo : null
  const cajas = [[n.enviados, 'enviados'], [n.abiertos, 'abiertos'], [n.clics, 'tocó enlace']] as const

  const cuerpo = (
    <>
      {data.envios.length > 0 ? (
        <div className="grid grid-cols-3 gap-2">
          {cajas.map(([valor, texto]) => (
            <div key={texto}>
              <p className="font-heading text-lg font-semibold leading-tight">{valor}</p>
              <p className="text-xs text-muted-foreground">{texto}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{data.email ? 'Todavía no se le mandó ningún mail.' : 'No tiene mail cargado.'}</p>
      )}
      {ultimo?.enviadoAt && <p className="text-xs text-muted-foreground">Último: {ultimo.mail}, {formatFechaHoraAR(ultimo.enviadoAt)}. {GRUPO[grupoDe(ultimo)]}.</p>}
      {proximo && <p className="text-xs text-muted-foreground">Próximo: {proximo.nombre}, {cuandoSale(proximo.desde, data.activo)}.</p>}
      {data.baja && <p className="text-xs text-destructive">No recibe más mails.</p>}
      <button type="button" onClick={onVer} className="text-xs font-semibold text-primary hover:underline max-md:min-h-[44px]">
        {data.total > 1 ? `Ver los ${data.total} mails` : data.total === 1 ? 'Ver el mail' : 'Abrir mails'}
      </button>
    </>
  )

  if (tarjeta) {
    return (
      <div className="bg-card border border-border rounded-lg p-4 space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Mails</h2>
        {cuerpo}
      </div>
    )
  }
  return (
    <div className="mb-4">
      <div className="px-4 py-1.5"><span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Mails</span></div>
      <div className="mx-4 rounded-md border border-border p-2.5 space-y-1.5">{cuerpo}</div>
    </div>
  )
}

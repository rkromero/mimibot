'use client'

import { useState } from 'react'
import { Calculator, ChevronDown, Package } from 'lucide-react'
import CargarPedidoButton from '@/components/chat/CargarPedidoButton'
import { accionPrincipal, claseAccion, type AccionLead } from '@/lib/leads/acciones'
import { cn } from '@/lib/utils'
import { esperandoUltimoSeguimiento } from './ResumenLeadChips'
import AgendarLlamadaButton from './AgendarLlamadaButton'
import AvisoMuestraButton from './AvisoMuestraLead'
import { CotizarModal } from './CotizadorLead'
import RecordatorioLeadButton from './RecordatorioLead'
import UltimoSeguimientoButton, { type SeguimientoLead } from './UltimoSeguimientoLead'
import type { PipelineStage } from '@/types/db'

type Props = {
  lead: SeguimientoLead & {
    id: string
    isOpen: boolean
    stage?: PipelineStage | null
    recordatorioAt: string | null
    recordatorioNota: string | null
    muestraEntregadaAt: Date | string | null
    muestraAvisadaAt: Date | string | null
  }
  /** Ya tiene una muestra cargada y en curso: no se puede cargar otra hasta que se entregue */
  muestraEnCurso: boolean
  /** Ya se le mandó una muestra alguna vez */
  tuvoMuestra: boolean
  puedeCargarPedido: boolean
  onEnviarMuestra: () => void
  /** Todo a la vista, sin "Más acciones" (hoja del celular) */
  abierto?: boolean
}

/** Botones de la ficha: el que corresponde a la etapa, destacado, y los demás en "Más acciones". */
export default function AccionesLead({ lead, muestraEnCurso, tuvoMuestra, puedeCargarPedido, onEnviarMuestra, abierto }: Props) {
  const [mas, setMas] = useState(false)
  const [cotizando, setCotizando] = useState(false)

  let principal = accionPrincipal(lead)
  // Si lo que toca no se puede hacer (ya hay una muestra en camino), lo que sigue es el pedido
  if (principal === 'muestra' && muestraEnCurso) principal = 'pedido'
  if (principal === 'pedido' && !puedeCargarPedido) principal = null

  const es = (a: AccionLead) => principal === a
  const botones: Partial<Record<AccionLead | 'llamada' | 'ultimo', React.ReactNode>> = {
    'avisar-muestra': lead.muestraEntregadaAt && <AvisoMuestraButton leadId={lead.id} aviso={lead} principal={es('avisar-muestra')} />,
    cotizar: (
      <button type="button" onClick={() => setCotizando(true)} className={claseAccion(es('cotizar'))}>
        <Calculator size={15} />
        Cotizar
      </button>
    ),
    muestra: !muestraEnCurso && (
      <button type="button" onClick={onEnviarMuestra} className={claseAccion(es('muestra'))}>
        <Package size={15} />
        {tuvoMuestra ? 'Enviar otra muestra' : 'Enviar muestra'}
      </button>
    ),
    // Sin destacar no se repite: ya está arriba del chat
    pedido: es('pedido') && <CargarPedidoButton leadId={lead.id} ancho principal />,
    recordar: <RecordatorioLeadButton leadId={lead.id} recordatorioAt={lead.recordatorioAt} recordatorioNota={lead.recordatorioNota} principal={es('recordar')} />,
    llamada: <AgendarLlamadaButton leadId={lead.id} stage={lead.stage} />,
    ultimo: <UltimoSeguimientoButton leadId={lead.id} seguimiento={lead} />,
  }
  // Lo que ya está en marcha (un recordatorio puesto, el cierre esperando) no se esconde
  const enMarcha = (clave: string) =>
    (clave === 'recordar' && !!lead.recordatorioAt) || (clave === 'ultimo' && esperandoUltimoSeguimiento(lead))
  const otros = Object.entries(botones).filter(([clave, boton]) => clave !== principal && boton)
  const resto = otros.filter(([clave]) => abierto || !enMarcha(clave))

  return (
    <div className="px-4 py-3 border-b border-border space-y-2">
      {principal && botones[principal]}
      {!abierto && otros.filter(([clave]) => enMarcha(clave)).map(([clave, boton]) => <div key={clave}>{boton}</div>)}
      {!abierto && (
        <button type="button" onClick={() => setMas((v) => !v)} aria-expanded={mas} className={claseAccion()}>
          Más acciones
          <ChevronDown size={15} className={cn('transition-transform', mas && 'rotate-180')} />
        </button>
      )}
      {(abierto || mas) && (
        <div className={cn('gap-2', abierto ? 'grid grid-cols-1 min-[360px]:grid-cols-2' : 'flex flex-col')}>
          {resto.map(([clave, boton]) => <div key={clave} className="min-w-0">{boton}</div>)}
        </div>
      )}
      {cotizando && <CotizarModal destino={{ tipo: 'lead', id: lead.id }} onClose={() => setCotizando(false)} />}
    </div>
  )
}

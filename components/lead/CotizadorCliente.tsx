'use client'

import { useState, type ReactNode } from 'react'
import { Calculator, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'
import BottomSheet from '@/components/shared/BottomSheet'
import { CotizarModal, PropuestasList, usePropuestas } from './CotizadorLead'

const botonClass =
  'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-border text-foreground hover:bg-accent transition-colors'

/**
 * Cotizar a alguien que ya es cliente: botón "Cotizar" y sus propuestas, para
 * mandarlas por WhatsApp o email igual que a un lead. `compacto` es la versión
 * del chat en el celular: una sola línea, con la lista en una hoja inferior y
 * `accion` (cargar pedido) a la derecha.
 */
export default function CotizadorCliente({ clienteId, compacto, accion }: { clienteId: string; compacto?: boolean; accion?: ReactNode }) {
  const destino = { tipo: 'cliente', id: clienteId } as const
  const [cotizando, setCotizando] = useState(false)
  const [listaAbierta, setListaAbierta] = useState(false)
  const { data: propuestas = [] } = usePropuestas(destino)

  return (
    <>
      <div className={cn('flex items-center gap-2 border-b border-border', compacto ? 'px-3 py-1.5 bg-card shrink-0' : 'px-4 py-2.5')}>
        <button type="button" onClick={() => setCotizando(true)} className={cn(botonClass, compacto && 'min-h-[44px]')}>
          <Calculator size={13} />
          Cotizar
        </button>
        {compacto && propuestas.length > 0 && (
          <button type="button" onClick={() => setListaAbierta(true)} className={cn(botonClass, 'min-h-[44px]')}>
            <FileText size={13} />
            {propuestas.length === 1 ? '1 propuesta' : `${propuestas.length} propuestas`}
          </button>
        )}
        {accion}
      </div>

      {compacto ? (
        <BottomSheet open={listaAbierta} onClose={() => setListaAbierta(false)} title="Propuestas del cliente">
          <div className="-mx-4 -mt-1">
            <PropuestasList destino={destino} mobile />
          </div>
        </BottomSheet>
      ) : (
        <PropuestasList destino={destino} />
      )}

      {cotizando && (
        <CotizarModal
          destino={destino}
          onClose={() => setCotizando(false)}
          // En el celular la propuesta recién creada se manda desde la hoja
          onCreada={() => setListaAbierta(true)}
        />
      )}
    </>
  )
}

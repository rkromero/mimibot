'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { Reunion } from '@/app/api/admin/reuniones/route'
import { formatFechaHoraAR } from '@/lib/dates'
import Modal, { botonCls, campoCls, enviar } from './Modal'

export default function CancelarReunionModal({ r, onClose, onListo }: { r: Reunion; onClose: () => void; onListo: () => void }) {
  const [motivo, setMotivo] = useState('')
  const cancelar = useMutation({
    mutationFn: () => enviar('/api/admin/reuniones/cancelar', { eventoId: r.eventoId, motivo }),
    onSuccess: () => onListo(),
  })

  return (
    <Modal titulo="Cancelar la reunión" onClose={onClose} acciones={
      <>
        <button type="button" className={botonCls} onClick={onClose}>Volver</button>
        <button type="button" disabled={cancelar.isPending} onClick={() => cancelar.mutate()}
          className="px-3 py-1.5 text-sm font-medium rounded-md bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50">
          {cancelar.isPending ? 'Cancelando...' : 'Cancelar la reunión'}
        </button>
      </>
    }>
      <p className="text-sm text-foreground">
        {r.nombre ?? r.email ?? 'Sin nombre'}, {formatFechaHoraAR(r.inicio)}. No se puede deshacer: habría que agendar otra.
      </p>
      <label className="block space-y-1">
        <span className="text-sm text-foreground">Motivo (opcional)</span>
        <textarea rows={3} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={campoCls} />
        <span className="block text-xs text-muted-foreground">Calendly le avisa por mail a la persona y le muestra este motivo. Si lo dejás vacío, dice &quot;Tuvimos que cancelar esta reunión.&quot;</span>
      </label>
      {cancelar.error && <p role="alert" className="text-sm text-destructive">{cancelar.error.message}</p>}
    </Modal>
  )
}

'use client'

import { useQuery } from '@tanstack/react-query'
import { Cargando, Modal, VistaMail, pedir } from './comun'

/** Muestra el mail tal como lo recibió el lead. */
export default function VerMail({ envioId, onClose }: { envioId: string; onClose: () => void }) {
  const { data, error } = useQuery<{ asunto: string; html: string }>({
    queryKey: ['mail-envio', envioId],
    queryFn: () => pedir(`/api/mail-envios/${envioId}`),
  })
  return (
    <Modal titulo={data?.asunto ?? 'Mail'} onClose={onClose}>
      {data ? <VistaMail html={data.html} className="h-[70vh]" /> : error ? <p className="text-sm text-destructive">{error.message}</p> : <Cargando />}
    </Modal>
  )
}

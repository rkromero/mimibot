'use client'

import { PhoneCall } from 'lucide-react'
import { claseAccion } from '@/lib/leads/acciones'
import { useMoverEtapaLead } from './useMoverEtapaLead'
import type { PipelineStage } from '@/types/db'

/** Slug fijo de la etapa "Llamada" a la que pasa el lead con "Agendar llamada" (ver migración 0071 / seed). */
export const SLUG_ETAPA_AGENDAR_LLAMADA = 'agendar-llamada'

type Props = {
  leadId: string
  /** Etapa actual del lead: si ya está en "Llamada" el botón queda deshabilitado */
  stage: PipelineStage | null | undefined
}

// "Agendar llamada": mueve el lead a la etapa "Llamada" del pipeline con un clic, sin abrir el
// desplegable de etapa. Si la etapa no existe (la borraron), no se muestra.
export default function AgendarLlamadaButton({ leadId, stage }: Props) {
  const { stages, isSaving, moverA } = useMoverEtapaLead(leadId)
  const destino = stages.find((s) => s.slug === SLUG_ETAPA_AGENDAR_LLAMADA)
  if (!destino) return null

  const yaEsta = stage?.id === destino.id

  return (
    <button
      type="button"
      onClick={() => void moverA(destino.id)}
      disabled={isSaving || yaEsta}
      title={yaEsta ? `El lead ya está en "${destino.name}"` : `Mover el lead a "${destino.name}"`}
      className={claseAccion()}
    >
      <PhoneCall size={15} />
      Agendar llamada
    </button>
  )
}

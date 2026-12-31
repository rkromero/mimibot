'use client'

import { useQuery } from '@tanstack/react-query'
import { pedir } from '@/components/admin/mails/comun'
import { formatFechaHoraAR } from '@/lib/dates'
import type { GrupoMail } from '@/lib/mails/resumen'
import type { MailsDelLead } from '@/lib/mails/registro'

type Opcion = { id: string; nombre: string }
export type DatosMails = MailsDelLead & { activo: boolean; opciones?: { cadenas: Opcion[]; mails: Opcion[] } }

/** Los mails del lead. La ficha, la pestaña y su contador comparten la consulta. */
export function useMailsLead(leadId: string | null | undefined, opciones = false) {
  return useQuery<DatosMails>({
    queryKey: ['lead-mails', leadId, opciones],
    queryFn: () => pedir(`/api/leads/${leadId}/mails${opciones ? '?opciones=1' : ''}`),
    enabled: !!leadId,
    placeholderData: (previo, consulta) => (consulta?.queryKey[1] === leadId ? previo : undefined),
    refetchInterval: 60_000,
    retry: false,
  })
}

/** Cuándo sale el próximo de la cadena, en palabras. */
export function cuandoSale(desde: Date | string, activo: boolean): string {
  if (!activo) return 'cuando se activen los envíos'
  return new Date(desde) > new Date() ? formatFechaHoraAR(desde) : 'en el próximo horario de envío'
}

export const PUNTO: Record<GrupoMail, string> = {
  clic: 'bg-green-700', abierto: 'bg-green-400', sin_abrir: 'bg-amber-400', por_salir: 'bg-blue-400', problema: 'bg-red-500',
}
export const GRUPO: Record<GrupoMail, string> = {
  clic: 'Tocó un enlace', abierto: 'Abierto', sin_abrir: 'Sin abrir', por_salir: 'Por salir', problema: 'Con problemas',
}

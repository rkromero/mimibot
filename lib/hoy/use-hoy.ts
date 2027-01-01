'use client'

import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCrmEvents } from '@/lib/realtime/use-crm-events'
import type { AlcanceHoy, DatosHoy } from './tipos'

async function traerHoy(alcance: AlcanceHoy): Promise<DatosHoy> {
  const res = await fetch(`/api/hoy?alcance=${alcance}`)
  if (!res.ok) throw new Error('No se pudo cargar lo de hoy')
  return ((await res.json()) as { data: DatosHoy }).data
}

/** Lo de Hoy, compartido entre la pantalla y la burbuja del menú. */
export function useHoy(alcance: AlcanceHoy, enabled = true) {
  return useQuery<DatosHoy>({
    queryKey: ['hoy', alcance],
    queryFn: () => traerHoy(alcance),
    enabled,
    staleTime: 60_000,
    refetchInterval: 180_000,
  })
}

const EVENTOS = new Set(['new_message', 'lead_updated', 'muestra_despachada', 'muestra_avisada'])

/** Refresca Hoy cuando pasa algo con un lead. Se usa una sola vez, en el marco de la app. */
export function useHoyEnVivo(enabled: boolean) {
  const queryClient = useQueryClient()
  const onEvento = useCallback((ev: Record<string, unknown>) => {
    if (EVENTOS.has(String(ev.type))) void queryClient.invalidateQueries({ queryKey: ['hoy'] })
  }, [queryClient])
  useCrmEvents(enabled, onEvento)
}

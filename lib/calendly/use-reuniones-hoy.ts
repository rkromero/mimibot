'use client'

import { useQuery } from '@tanstack/react-query'

/**
 * Reuniones de hoy, para la burbuja del menú. La clave empieza igual que la de
 * la pantalla de Reuniones: al crear o cancelar una, también se actualiza.
 */
export function useReunionesHoy(enabled: boolean): number {
  const { data } = useQuery<number>({
    queryKey: ['admin-reuniones', 'hoy'],
    queryFn: async () => {
      const res = await fetch('/api/admin/reuniones/hoy')
      if (!res.ok) throw new Error('No se pudieron contar las reuniones de hoy')
      const json = await res.json() as { data: { total: number } }
      return json.data.total
    },
    enabled,
    staleTime: 60_000,
    refetchInterval: 120_000,
  })
  return data ?? 0
}

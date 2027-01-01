import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import type { LeadFilters } from '@/lib/validations/lead'
import { claveColumna, claveLista, claveTotales, paramsDeFiltros, TODAS, traerPaginaLeads, type PaginaLeads } from '@/lib/leads/cache'
import type { TotalesEtapas } from '@/lib/leads/listado'

const comun = {
  initialPageParam: null as string | null,
  getNextPageParam: (ultima: PaginaLeads) => ultima.nextCursor ?? undefined,
  staleTime: 30_000,
  refetchOnWindowFocus: false,
}

/** Tarjetas de una columna del tablero, de a 20. */
export function useColumna(stageId: string, filters: LeadFilters, enabled: boolean) {
  return useInfiniteQuery({
    ...comun,
    queryKey: claveColumna(stageId, filters),
    queryFn: ({ pageParam }) => traerPaginaLeads(filters, { stageId, limit: '20', cursor: pageParam }),
    enabled,
  })
}

/** El Listado de una etapa (o de todos los abiertos), de a 50. */
export function useListado(stageId: string, filters: LeadFilters, enabled: boolean) {
  return useInfiniteQuery({
    ...comun,
    queryKey: claveLista(stageId, filters),
    queryFn: ({ pageParam }) => traerPaginaLeads(filters, { stageId: stageId === TODAS ? null : stageId, limit: '50', cursor: pageParam }),
    enabled,
  })
}

/** Cuántos leads y cuánta plata hay en cada etapa, con los filtros puestos. */
export function useTotales(filters: LeadFilters) {
  return useQuery({
    queryKey: claveTotales(filters),
    queryFn: async () => {
      const params = paramsDeFiltros(filters)
      params.set('totales', '1')
      const res = await fetch(`/api/leads?${params.toString()}`)
      if (!res.ok) throw new Error('Error al cargar los totales')
      return ((await res.json()) as { data: TotalesEtapas }).data
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  }).data
}

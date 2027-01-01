import { useInfiniteQuery, useQueries } from '@tanstack/react-query'
import type { PipelineStage } from '@/types/db'
import type { LeadFilters } from '@/lib/validations/lead'
import type { ColumnPage } from './KanbanColumn'

const POR_PAGINA = 50

/** Filtros del Pipeline como parámetros de GET /api/leads. */
export function paramsDeFiltros(filters: LeadFilters): URLSearchParams {
  const params = new URLSearchParams()
  const claves = ['agentId', 'tagId', 'source', 'search', 'recordatorio', 'muestra', 'canal', 'arquetipo'] as const
  for (const k of claves) {
    const valor = filters[k]
    if (valor) params.set(k, valor)
  }
  return params
}

async function traerPagina(stageId: string, filters: LeadFilters, limite: number, cursor?: string | null): Promise<ColumnPage> {
  const params = paramsDeFiltros(filters)
  params.set('stageId', stageId)
  params.set('limit', String(limite))
  if (cursor) params.set('cursor', cursor)
  const res = await fetch(`/api/leads?${params.toString()}`)
  if (!res.ok) throw new Error('Error al cargar leads')
  return res.json() as Promise<ColumnPage>
}

/**
 * Ganados y perdidos del Listado. Son muchos y crecen siempre, así que se
 * traen de a páginas y recién al elegir la etapa; para los chips alcanza con
 * el total.
 */
export function useLeadsCerrados(stages: PipelineStage[], stageId: string, filters: LeadFilters, habilitado: boolean) {
  const terminales = stages.filter((s) => s.isTerminal)
  const etapa = terminales.find((s) => s.id === stageId) ?? null

  const totales = useQueries({
    queries: terminales.map((s) => ({
      queryKey: ['leads-list', 'total', s.id, filters],
      queryFn: async () => (await traerPagina(s.id, filters, 1)).total,
      enabled: habilitado,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    })),
  })

  const lista = useInfiniteQuery({
    queryKey: ['leads-list', 'cerrados', stageId, filters],
    queryFn: ({ pageParam }) => traerPagina(stageId, filters, POR_PAGINA, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima: ColumnPage) => ultima.nextCursor ?? undefined,
    enabled: habilitado && !!etapa,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  })

  return {
    etapa,
    total: (id: string) => totales[terminales.findIndex((s) => s.id === id)]?.data ?? 0,
    leads: lista.data?.pages.flatMap((p) => p.data) ?? [],
    cargando: lista.isLoading,
    hayMas: lista.hasNextPage,
    cargandoMas: lista.isFetchingNextPage,
    cargarMas: () => void lista.fetchNextPage(),
  }
}

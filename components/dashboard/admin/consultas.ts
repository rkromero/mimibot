'use client'

/** Consultas del Dashboard que usan varias secciones: se piden una sola vez. */
import { useQuery } from '@tanstack/react-query'
import type { AdminDashboardStats, Granularidad } from '@/lib/admin/dashboard.service'

export type Alcance = { territorioId?: string; gerenteId?: string }

/** Filtro de territorio o de gerente como parámetros (el territorio manda). */
export function paramsAlcance(base: Record<string, string>, { territorioId, gerenteId }: Alcance): string {
  const qs = new URLSearchParams(base)
  if (territorioId) qs.set('territorioId', territorioId)
  else if (gerenteId) qs.set('gerenteId', gerenteId)
  return qs.toString()
}

export async function traerDatos<T>(url: string, error: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(error)
  return ((await res.json()) as { data: T }).data
}

export type UsuarioDashboard = {
  id: string
  name: string | null
  email: string
  role: 'admin' | 'gerente' | 'agent' | 'vendedor' | 'rtv'
  avatarColor: string
  isActive: boolean
}

export const useUsuariosDashboard = () => useQuery({
  queryKey: ['dashboard', 'usuarios'],
  queryFn: () => traerDatos<UsuarioDashboard[]>('/api/users', 'Error al cargar usuarios'),
  staleTime: 5 * 60_000,
})

/** Indicadores del período; también traen el saldo por cobrar, que no depende del período. */
export const useKpisDashboard = (granularidad: Granularidad, alcance: Alcance) => {
  const qs = paramsAlcance({ granularidad }, alcance)
  return useQuery({
    queryKey: ['dashboard', 'kpis', qs],
    queryFn: () => traerDatos<AdminDashboardStats>(`/api/admin/dashboard-kpis?${qs}`, 'Error al cargar indicadores'),
    staleTime: 60_000,
  })
}

/**
 * Leads que el navegador tiene cargados (columnas del tablero y Listado). Cuando
 * cambia uno se trae solo ese y se acomoda en su lugar, sin recargar el resto.
 */
import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import type { LeadFilters } from '@/lib/validations/lead'
import type { LeadWithContact } from '@/types/db'

export type PaginaLeads = { data: LeadWithContact[]; nextCursor: string | null }
export type PaginasLeads = InfiniteData<PaginaLeads, string | null>

/** Clave de etapa de la lista con todos los abiertos. */
export const TODAS = 'all'

export const claveFiltros = (f: LeadFilters) => JSON.stringify(f)
export const claveColumna = (stageId: string, f: LeadFilters) => ['leads-col', stageId, claveFiltros(f)] as const
export const claveLista = (stageId: string, f: LeadFilters) => ['leads-list', stageId, claveFiltros(f)] as const
export const claveTotales = (f: LeadFilters) => ['leads-totales', claveFiltros(f)] as const

/** Filtros del Pipeline como parámetros de GET /api/leads. */
export function paramsDeFiltros(filters: LeadFilters): URLSearchParams {
  const params = new URLSearchParams()
  for (const [clave, valor] of Object.entries(filters)) if (valor) params.set(clave, String(valor))
  return params
}

export async function traerPaginaLeads(filters: LeadFilters, extra: Record<string, string | null | undefined>): Promise<PaginaLeads> {
  const params = paramsDeFiltros(filters)
  for (const [clave, valor] of Object.entries(extra)) if (valor) params.set(clave, valor)
  const res = await fetch(`/api/leads?${params.toString()}`)
  if (!res.ok) throw new Error('Error al cargar leads')
  return res.json() as Promise<PaginaLeads>
}

/** Va en la lista de esa etapa: los abiertos en la suya y en "todas"; los cerrados, solo en Ganado o Perdido. */
export function pertenece(stageId: string, lead: LeadWithContact): boolean {
  if (stageId === TODAS) return lead.isOpen
  return lead.stageId === stageId && (lead.isOpen || lead.stage.isTerminal)
}

const orden = (l: LeadWithContact) => new Date(l.cierreAt ?? l.updatedAt).getTime()

/** Saca el lead de las páginas y, si sigue yendo ahí (`lead`), lo pone donde le toca por fecha. */
export function reubicarLead(paginas: PaginasLeads, leadId: string, lead: LeadWithContact | null): PaginasLeads {
  const pages = paginas.pages.map((p) => ({ ...p, data: p.data.filter((l) => l.id !== leadId) }))
  if (lead) {
    const t = orden(lead)
    const pagina = pages.find((p) => p.data.some((l) => orden(l) <= t))
    const ultima = pages.at(-1)
    if (pagina) pagina.data.splice(pagina.data.findIndex((l) => orden(l) <= t), 0, lead)
    // Más viejo que todo lo cargado: si quedan páginas por traer, va a venir en la suya
    else if (ultima && !ultima.nextCursor) ultima.data.push(lead)
  }
  return { ...paginas, pages }
}

const PREFIJOS = ['leads-col', 'leads-list'] as const

async function refrescarAhora(qc: QueryClient, leadId: string) {
  const consultas = PREFIJOS.flatMap((p) => qc.getQueryCache().findAll({ queryKey: [p] }))
  // Lo que no está en pantalla se vuelve a pedir recién cuando se abre
  for (const p of PREFIJOS) void qc.invalidateQueries({ queryKey: [p], refetchType: 'none', type: 'inactive' })
  void qc.invalidateQueries({ queryKey: ['leads-totales'] })

  const activas = consultas.filter((c) => c.isActive() && c.state.data)
  const filtros = new Set(activas.map((c) => String(c.queryKey[2])))
  await Promise.all([...filtros].map(async (clave) => {
    const { data } = await traerPaginaLeads(JSON.parse(clave) as LeadFilters, { leadId })
    const lead = data[0] ?? null
    for (const c of activas.filter((q) => q.queryKey[2] === clave)) {
      qc.setQueryData<PaginasLeads>(c.queryKey, (viejas) =>
        viejas && reubicarLead(viejas, leadId, lead && pertenece(String(c.queryKey[1]), lead) ? lead : null))
    }
  }))
}

const pendientes = new Map<string, ReturnType<typeof setTimeout>>()

/** Vuelve a traer un solo lead. Varios avisos seguidos del mismo lead son un solo pedido. */
export function refrescarLead(qc: QueryClient, leadId: string): void {
  clearTimeout(pendientes.get(leadId))
  pendientes.set(leadId, setTimeout(() => {
    pendientes.delete(leadId)
    refrescarAhora(qc, leadId).catch(() => {
      for (const p of PREFIJOS) void qc.invalidateQueries({ queryKey: [p] })
    })
  }, 300))
}

/** Recarga todo lo del Pipeline: para cambios de muchos leads a la vez. */
export function refrescarPipeline(qc: QueryClient): void {
  for (const p of [...PREFIJOS, 'leads-totales']) void qc.invalidateQueries({ queryKey: [p] })
}

'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { nombreLead } from '@/lib/clientes/nombre'
import type { LeadEncontrado } from '@/lib/clientes/busqueda'

/** Al buscar en Clientes: los que están en el pipeline y todavía no tienen ficha. */
export default function LeadsSinCliente({ search }: { search: string }) {
  const q = search.trim()
  const { data: leads = [] } = useQuery<LeadEncontrado[]>({
    queryKey: ['leads-sin-cliente', q],
    queryFn: async () => {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`)
      if (!res.ok) return []
      return ((await res.json()) as { leads: LeadEncontrado[] }).leads
    },
    enabled: q.length >= 2,
    staleTime: 30_000,
  })
  if (q.length < 2 || leads.length === 0) return null

  return (
    <section className="mt-4 bg-card border border-border rounded-lg overflow-hidden">
      <h2 className="px-3 py-2 text-sm font-medium text-muted-foreground border-b border-border">
        En el pipeline, todavía sin muestra ni pedido
      </h2>
      {leads.map((l) => {
        const n = nombreLead(l.nombre, l.empresa)
        return (
          <Link
            key={l.id}
            href={`/pipeline?lead=${l.id}`}
            className="flex items-center gap-3 px-3 py-2.5 border-b border-border last:border-0 hover:bg-accent/60 transition-colors"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium text-foreground truncate">{n.principal}</span>
              {n.secundario && <span className="block text-xs text-muted-foreground truncate">{n.secundario}</span>}
            </span>
            <span className="text-xs text-muted-foreground shrink-0">{l.etapa}</span>
            <ChevronRight size={16} className="text-muted-foreground shrink-0" />
          </Link>
        )
      })}
    </section>
  )
}

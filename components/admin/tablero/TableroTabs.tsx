'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const PESTANAS = [
  { href: '/admin/tablero', label: 'Resumen' },
  { href: '/admin/ventas', label: 'Ventas' },
  { href: '/admin/fuentes', label: 'Fuentes' },
  { href: '/admin/dashboard', label: 'Equipo' },
] as const

/** El Tablero del administrador: una sola entrada en el menú y cuatro pestañas. */
export default function TableroTabs() {
  const pathname = usePathname()
  return (
    <nav aria-label="Tablero" className="shrink-0 border-b border-border bg-background overflow-x-auto">
      <div className="flex gap-1 px-4 md:px-6 max-w-6xl mx-auto">
        {PESTANAS.map((p) => {
          const activa = pathname.startsWith(p.href)
          return (
            <Link
              key={p.href}
              href={p.href}
              aria-current={activa ? 'page' : undefined}
              className={cn(
                'inline-flex items-center min-h-[44px] px-3 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors',
                activa ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {p.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

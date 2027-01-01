'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LogOut, X } from 'lucide-react'
import { signOut } from 'next-auth/react'
import type { Session } from 'next-auth'
import Avatar from '@/components/shared/Avatar'
import BrandLogo from '@/components/shared/BrandLogo'
import { useInboxUnreadTotal } from '@/lib/inbox/use-unread-total'
import { useReunionesHoy } from '@/lib/calendly/use-reuniones-hoy'
import { useHoy } from '@/lib/hoy/use-hoy'
import { ROLES_CON_HOY } from '@/lib/authz/roles'
import { cn } from '@/lib/utils'
import { hrefActivo, menuDelRol, type RolMenu } from './menu'

type User = Session['user']

/** Burbuja con una cantidad; sin nada que contar no se ve. */
export function Burbuja({ n }: { n?: number }) {
  if (!n) return null
  return (
    <span className="min-w-[18px] px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[11.5px] font-bold text-center tabular-nums leading-none">
      {n > 99 ? '99+' : n}
    </span>
  )
}

/** Los ítems del menú con sus burbujas; lo usan la barra lateral y el menú del celular. */
export function ListaMenu({ user, tactil, onElegir }: { user: User; tactil?: boolean; onElegir?: () => void }) {
  const pathname = usePathname()
  const grupos = menuDelRol(user.role as RolMenu)
  const activo = hrefActivo(grupos, pathname)
  const conHoy = ROLES_CON_HOY.has(user.role)
  const burbujas: Record<string, number | undefined> = {
    '/hoy': useHoy('mio', conHoy).data?.total,
    '/inbox': useInboxUnreadTotal(conHoy),
    '/admin/reuniones': useReunionesHoy(user.role === 'admin'),
  }
  return (
    <nav className="flex-1 py-2 px-2 overflow-y-auto" aria-label="Navegación principal">
      {grupos.map((grupo, i) => (
        <div key={grupo.label} className={cn('pb-1', i > 0 && 'pt-4')}>
          <p className="px-2.5 pb-1 text-xs font-semibold text-muted-foreground">{grupo.label}</p>
          <div className="space-y-0.5">
            {grupo.items.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={onElegir}
                aria-current={activo === href ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 px-2.5 rounded-md text-sm transition-colors duration-100',
                  tactil ? 'min-h-[44px]' : 'py-1.5',
                  activo === href
                    ? 'bg-accent text-foreground font-medium'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <Icon size={tactil ? 18 : 15} strokeWidth={1.75} />
                <span className="flex-1">{label}</span>
                <Burbuja n={burbujas[href]} />
              </Link>
            ))}
          </div>
        </div>
      ))}
    </nav>
  )
}

export function PieUsuario({ user }: { user: User }) {
  return (
    <div className="border-t border-border p-3 shrink-0 flex items-center gap-2">
      <Avatar name={user.name ?? user.email} color={user.avatarColor} size="sm" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{user.name ?? 'Sin nombre'}</p>
        <p className="text-xs text-muted-foreground capitalize">{user.role}</p>
      </div>
      <button
        onClick={() => signOut({ callbackUrl: '/login' })}
        className="p-3 -m-2 text-muted-foreground hover:text-foreground transition-colors duration-100"
        title="Cerrar sesión"
        aria-label="Cerrar sesión"
      >
        <LogOut size={16} />
      </button>
    </div>
  )
}

/** Menú completo en el celular: entra desde la izquierda. */
export function MenuCelular({ user, onCerrar }: { user: User; onCerrar: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCerrar])
  return (
    <div className="md:hidden">
      <div className="fixed inset-0 z-50 bg-black/40" onClick={onCerrar} aria-hidden />
      <aside role="dialog" aria-modal="true" aria-label="Menú" className="fixed left-0 top-0 bottom-0 z-50 w-72 max-w-[85vw] bg-card border-r border-border flex flex-col pb-safe">
        <div className="h-12 flex items-center px-4 border-b border-border shrink-0">
          <span className="flex-1"><BrandLogo className="h-4 w-auto text-primary dark:text-white" /></span>
          <button type="button" onClick={onCerrar} className="p-3 -mr-3 text-muted-foreground hover:text-foreground" aria-label="Cerrar menú">
            <X size={20} />
          </button>
        </div>
        <ListaMenu user={user} tactil onElegir={onCerrar} />
        <PieUsuario user={user} />
      </aside>
    </div>
  )
}

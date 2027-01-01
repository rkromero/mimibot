'use client'

import { Search } from 'lucide-react'
import type { Session } from 'next-auth'
import BrandLogo from '@/components/shared/BrandLogo'
import NotificacionesBell from '@/components/notificaciones/NotificacionesBell'
import { ListaMenu, PieUsuario } from './Menu'

/** Menú lateral de la computadora. */
export default function Sidebar({ user, onSearchOpen }: { user: Session['user']; onSearchOpen?: () => void }) {
  return (
    <aside className="hidden md:flex flex-col w-52 border-r border-border bg-card shrink-0">
      <div className="h-12 flex items-center px-4 border-b border-border shrink-0">
        <span className="flex-1"><BrandLogo className="h-5 w-auto text-primary dark:text-white" /></span>
        {user.role !== 'fabrica' && <NotificacionesBell className="mr-1" />}
        {onSearchOpen && (
          <button
            onClick={onSearchOpen}
            className="p-1 text-muted-foreground hover:text-foreground transition-colors"
            title="Buscar (Ctrl+K)"
            aria-label="Abrir búsqueda"
          >
            <Search size={15} />
          </button>
        )}
      </div>
      <ListaMenu user={user} />
      <PieUsuario user={user} />
    </aside>
  )
}

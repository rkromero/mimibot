'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Inbox, LayoutGrid, Menu, Plus, ShoppingCart, Sun, Users } from 'lucide-react'
import type { Session } from 'next-auth'
import { useInboxUnreadTotal } from '@/lib/inbox/use-unread-total'
import { cn } from '@/lib/utils'

type Props = {
  user: Session['user']
  onNewPedido: () => void
  /** Abre el menú completo */
  onMas: () => void
}

const tabCls = 'flex flex-1 min-w-0 flex-col items-center justify-center gap-0.5 py-2 text-xs transition-colors min-h-[56px]'

function NavTab({ href, label, icon: Icon, unread = 0 }: { href: string; label: string; icon: React.ElementType; unread?: number }) {
  const pathname = usePathname()
  const activo = pathname === href || pathname.startsWith(`${href}/`)
  return (
    <Link href={href} aria-current={activo ? 'page' : undefined} className={cn(tabCls, activo ? 'text-primary' : 'text-muted-foreground')}>
      <span className="relative">
        <Icon size={22} strokeWidth={activo ? 2 : 1.75} />
        {unread > 0 && (
          <span
            className="absolute -top-1 left-3 min-w-4 h-4 px-1 bg-primary text-primary-foreground text-[11.5px] rounded-full flex items-center justify-center tabular-nums"
            aria-label={`${unread} sin leer`}
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </span>
      <span className={activo ? 'font-semibold' : 'font-medium'}>{label}</span>
    </Link>
  )
}

/**
 * Barra de abajo en el celular. Admin: Hoy, Inbox, Pipeline, Pedidos y Más.
 * Ventas y gerente cargan pedidos en la calle: el botón del medio es ese.
 */
export default function BottomNav({ user, onNewPedido, onMas }: Props) {
  const unread = useInboxUnreadTotal(true)
  return (
    <nav aria-label="Accesos rápidos" className="fixed bottom-0 left-0 right-0 z-40 flex md:hidden border-t border-border bg-card pb-safe">
      <NavTab href="/hoy" label="Hoy" icon={Sun} />
      <NavTab href="/inbox" label="Inbox" icon={Inbox} unread={unread} />
      {user.role === 'admin' ? (
        <>
          <NavTab href="/pipeline" label="Pipeline" icon={LayoutGrid} />
          <NavTab href="/crm/pedidos" label="Pedidos" icon={ShoppingCart} />
        </>
      ) : (
        <>
          <button type="button" onClick={onNewPedido} aria-label="Nuevo pedido" className={cn(tabCls, 'text-muted-foreground')}>
            <span className="w-14 h-14 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg -mt-4 ring-4 ring-card">
              <Plus size={24} strokeWidth={2} />
            </span>
            <span className="font-medium">Pedido</span>
          </button>
          <NavTab href="/crm/clientes" label="Clientes" icon={Users} />
          <NavTab href="/pipeline" label="Pipeline" icon={LayoutGrid} />
        </>
      )}
      <button type="button" onClick={onMas} className={cn(tabCls, 'text-muted-foreground')}>
        <Menu size={22} strokeWidth={1.75} />
        <span className="font-medium">Más</span>
      </button>
    </nav>
  )
}

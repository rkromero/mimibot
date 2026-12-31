'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutGrid, Inbox, Settings, LogOut, Users, Package, ShoppingCart,
  Building2, BarChart3, Target, Map, TrendingDown, Boxes, Layers, Search, Truck,
  ClipboardList, History, ListChecks, Navigation, Wallet, Store,
  TrendingUp, Banknote, Calculator, Gauge, Megaphone, CalendarDays, Mail,
} from 'lucide-react'
import { signOut } from 'next-auth/react'
import { cn } from '@/lib/utils'
import Avatar from '@/components/shared/Avatar'
import BrandLogo from '@/components/shared/BrandLogo'
import type { Session } from 'next-auth'
import { useInboxUnreadTotal } from '@/lib/inbox/use-unread-total'
import { useReunionesHoy } from '@/lib/calendly/use-reuniones-hoy'
import NotificacionesBell from '@/components/notificaciones/NotificacionesBell'

type User = Session['user']
type Role = 'admin' | 'gerente' | 'agent' | 'vendedor' | 'fabrica' | 'rtv'

type NavItem = {
  href: string
  label: string
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>
  roles?: Role[]
}

type NavGroup = {
  label: string
  items: NavItem[]
}

const ALL_ROLES: Role[] = ['admin', 'gerente', 'agent', 'vendedor', 'rtv']

// Reglas de visibilidad por rol acordadas con el usuario:
//   - Agente: Pipeline, Inbox, Pedidos, Clientes, Dashboard, Morosos.
//   - Gerente: mismo menú que el agente. Las restricciones de qué datos ve
//     dentro de cada sección se aplican en el backend (filtros por territorio
//     y por agente). Sin items de admin (Productos / Stock / Territorios /
//     Config / Empresa / Sistema). Metas si es visible para gerente.
//   - Admin: todo.
//
// Productos no aparece para agente/gerente porque su único caso de uso es
// elegirlos al cargar un pedido, y eso se hace desde el modal — no necesitan
// la vista de listado.
const RAW_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Operación',
    items: [
      { href: '/pipeline', label: 'Pipeline', icon: LayoutGrid, roles: ALL_ROLES },
      { href: '/inbox', label: 'Inbox', icon: Inbox, roles: ALL_ROLES },
      { href: '/admin/reuniones', label: 'Reuniones', icon: CalendarDays, roles: ['admin'] },
      { href: '/crm/pedidos', label: 'Pedidos', icon: ShoppingCart, roles: ALL_ROLES },
      { href: '/admin/mails', label: 'Mails', icon: Mail, roles: ['admin'] },
      { href: '/admin/envios-masivos', label: 'Envíos masivos', icon: Megaphone, roles: ['admin'] },
      { href: '/admin/reparto', label: 'Reparto en curso', icon: Navigation, roles: ['admin', 'gerente'] },
      { href: '/admin/entregas', label: 'Pedidos entregados', icon: Truck, roles: ['admin', 'gerente'] },
    ],
  },
  {
    label: 'Maestros',
    items: [
      { href: '/crm/clientes', label: 'Clientes', icon: Users, roles: ALL_ROLES },
      { href: '/crm/productos', label: 'Productos', icon: Package, roles: ['admin'] },
      { href: '/stock', label: 'Stock', icon: Boxes, roles: ['admin'] },
      { href: '/territorios', label: 'Territorios', icon: Map, roles: ['admin'] },
    ],
  },
  {
    label: 'Análisis',
    items: [
      { href: '/dashboard', label: 'Mi Dashboard', icon: BarChart3, roles: ['agent', 'vendedor', 'rtv'] },
      { href: '/admin/dashboard', label: 'Dashboard', icon: BarChart3, roles: ['admin', 'gerente'] },
      { href: '/admin/tablero', label: 'Tablero de comando', icon: Gauge, roles: ['admin'] },
      { href: '/admin/fuentes', label: 'Fuentes de leads', icon: Megaphone, roles: ['admin'] },
      { href: '/admin/metas', label: 'Metas', icon: Target, roles: ['admin', 'gerente'] },
      { href: '/reportes/morosos', label: 'Morosos', icon: TrendingDown, roles: ALL_ROLES },
    ],
  },
  {
    label: 'Control',
    items: [
      { href: '/admin/resultado', label: 'Resultado', icon: TrendingUp, roles: ['admin'] },
      { href: '/admin/caja', label: 'Caja', icon: Banknote, roles: ['admin'] },
      { href: '/admin/gastos', label: 'Gastos', icon: Wallet, roles: ['admin'] },
      { href: '/admin/proveedores', label: 'Proveedores', icon: Store, roles: ['admin'] },
    ],
  },
  {
    label: 'Administración',
    items: [
      { href: '/admin/configuracion', label: 'Config. Negocio', icon: Settings, roles: ['admin'] },
      { href: '/admin/cotizador', label: 'Cotizador', icon: Calculator, roles: ['admin'] },
      { href: '/admin/empresa-config', label: 'Empresa', icon: Building2, roles: ['admin'] },
      { href: '/settings', label: 'Sistema', icon: Layers, roles: ['admin'] },
    ],
  },
]

export function filterGroups(role: Role): NavGroup[] {
  if (role === 'fabrica') {
    return [{
      label: 'Fábrica',
      items: [
        { href: '/fabrica', label: 'Pedidos Confirmados', icon: ClipboardList },
        { href: '/fabrica/historico', label: 'Histórico', icon: History },
        { href: '/fabrica/orden-trabajo', label: 'Orden de trabajo', icon: ListChecks },
        { href: '/fabrica/entregas', label: 'Entregas', icon: Truck },
      ],
    }]
  }
  return RAW_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || i.roles.includes(role as Exclude<Role, 'fabrica'>)) }))
    .filter((g) => g.items.length > 0)
}

/** Burbuja con una cantidad; sin nada que contar no se ve. */
export function Burbuja({ n }: { n?: number }) {
  if (!n) return null
  return (
    <span className="min-w-[18px] px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[11.5px] font-bold text-center tabular-nums leading-none">
      {n > 99 ? '99+' : n}
    </span>
  )
}

function SidebarLink({
  href,
  label,
  icon: Icon,
  pathname,
  badge,
}: NavItem & { pathname: string; badge?: number }) {
  const isActive =
    href === '/dashboard'
      ? pathname === '/dashboard' || pathname.startsWith('/dashboard/')
      : pathname.startsWith(href)

  return (
    <Link
      href={href}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-sm transition-colors duration-100',
        isActive
          ? 'bg-accent text-foreground font-medium'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      <Icon size={15} strokeWidth={1.75} />
      <span className="flex-1">{label}</span>
      <Burbuja n={badge} />
    </Link>
  )
}

export default function Sidebar({ user, onSearchOpen }: { user: User; onSearchOpen?: () => void }) {
  const pathname = usePathname()
  const groups = filterGroups(user.role as Role)

  // Burbuja de no leídos del inbox, en vivo (SSE); solo si el rol ve el inbox
  const tieneInbox = groups.some((g) => g.items.some((i) => i.href === '/inbox'))
  const unread = useInboxUnreadTotal(tieneInbox)
  const reunionesHoy = useReunionesHoy(user.role === 'admin')
  const burbujas: Record<string, number> = { '/inbox': unread, '/admin/reuniones': reunionesHoy }

  return (
    <aside className="hidden md:flex flex-col w-52 border-r border-border bg-card shrink-0">
      <div className="h-12 flex items-center px-4 border-b border-border shrink-0">
        <span className="flex-1">
          <BrandLogo className="h-5 w-auto text-primary dark:text-white" />
        </span>
        {tieneInbox && <NotificacionesBell className="mr-1" />}
        <button
          onClick={onSearchOpen}
          className="p-1 text-muted-foreground hover:text-foreground transition-colors"
          title="Buscar (Ctrl+K)"
          aria-label="Abrir búsqueda"
        >
          <Search size={15} />
        </button>
      </div>

      <nav className="flex-1 py-2 px-2 overflow-y-auto" aria-label="Navegación principal">
        {groups.map((group, gi) => (
          <div key={group.label} className={cn('pb-1', gi > 0 && 'pt-5')}>
            <p className="px-2.5 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <SidebarLink
                  key={item.href}
                  {...item}
                  pathname={pathname}
                  badge={burbujas[item.href]}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-border p-3 shrink-0">
        <div className="flex items-center gap-2">
          <Avatar name={user.name ?? user.email} color={user.avatarColor} size="sm" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground truncate">
              {user.name ?? 'Sin nombre'}
            </p>
            <p className="text-xs text-muted-foreground capitalize">{user.role}</p>
          </div>
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            className="p-1 text-muted-foreground hover:text-foreground transition-colors duration-100"
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}

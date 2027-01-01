import {
  LayoutGrid, Inbox, Settings, Users, Package, ShoppingCart, Building2, BarChart3, Target, Map, TrendingDown,
  Boxes, Layers, Truck, ClipboardList, History, ListChecks, Navigation, Wallet, Store, TrendingUp, Banknote,
  Calculator, Gauge, Megaphone, CalendarDays, Mail, Sun,
} from 'lucide-react'

export type RolMenu = 'admin' | 'gerente' | 'agent' | 'vendedor' | 'fabrica' | 'rtv'

export type ItemMenu = {
  href: string
  label: string
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>
  roles?: RolMenu[]
  /** Otras pantallas que también son de este ítem (pestañas del Tablero) */
  tambien?: string[]
}
export type GrupoMenu = { label: string; items: ItemMenu[] }

const TODOS: RolMenu[] = ['admin', 'gerente', 'agent', 'vendedor', 'rtv']
const VENTAS: RolMenu[] = ['agent', 'vendedor', 'rtv']

// Visibilidad por rol acordada con Rodo. Qué datos ve cada uno adentro de cada
// pantalla lo decide el servidor. Productos no aparece para ventas: los eligen
// al cargar un pedido.
const GRUPOS: GrupoMenu[] = [
  {
    label: 'Ventas',
    items: [
      { href: '/hoy', label: 'Hoy', icon: Sun, roles: TODOS },
      { href: '/inbox', label: 'Inbox', icon: Inbox, roles: TODOS },
      { href: '/pipeline', label: 'Pipeline', icon: LayoutGrid, roles: TODOS },
      { href: '/admin/reuniones', label: 'Reuniones', icon: CalendarDays, roles: ['admin'] },
      { href: '/admin/mails', label: 'Mails', icon: Mail, roles: ['admin'] },
      { href: '/admin/envios-masivos', label: 'Envíos masivos', icon: Megaphone, roles: ['admin'] },
    ],
  },
  {
    label: 'Clientes y pedidos',
    items: [
      { href: '/crm/clientes', label: 'Clientes', icon: Users, roles: TODOS },
      { href: '/crm/pedidos', label: 'Pedidos', icon: ShoppingCart, roles: TODOS },
      { href: '/reportes/morosos', label: 'Morosos', icon: TrendingDown, roles: TODOS },
    ],
  },
  {
    label: 'Producción y entregas',
    items: [
      { href: '/crm/productos', label: 'Productos', icon: Package, roles: ['admin'] },
      { href: '/stock', label: 'Stock', icon: Boxes, roles: ['admin'] },
      { href: '/admin/reparto', label: 'Reparto en curso', icon: Navigation, roles: ['admin', 'gerente'] },
      { href: '/admin/entregas', label: 'Pedidos entregados', icon: Truck, roles: ['admin', 'gerente'] },
    ],
  },
  {
    label: 'Números',
    items: [
      { href: '/dashboard', label: 'Mi Dashboard', icon: BarChart3, roles: VENTAS },
      { href: '/admin/dashboard', label: 'Dashboard', icon: BarChart3, roles: ['gerente'] },
      { href: '/admin/tablero', label: 'Tablero', icon: Gauge, roles: ['admin'], tambien: ['/admin/ventas', '/admin/fuentes', '/admin/dashboard'] },
      { href: '/admin/metas', label: 'Metas', icon: Target, roles: ['admin', 'gerente'] },
      { href: '/admin/resultado', label: 'Resultado', icon: TrendingUp, roles: ['admin'] },
      { href: '/admin/caja', label: 'Caja', icon: Banknote, roles: ['admin'] },
      { href: '/admin/gastos', label: 'Gastos', icon: Wallet, roles: ['admin'] },
      { href: '/admin/proveedores', label: 'Proveedores', icon: Store, roles: ['admin'] },
    ],
  },
  {
    label: 'Ajustes',
    items: [
      { href: '/admin/configuracion', label: 'Config. Negocio', icon: Settings, roles: ['admin'] },
      { href: '/admin/cotizador', label: 'Cotizador', icon: Calculator, roles: ['admin'] },
      { href: '/territorios', label: 'Territorios', icon: Map, roles: ['admin'] },
      { href: '/admin/empresa-config', label: 'Empresa', icon: Building2, roles: ['admin'] },
      { href: '/settings', label: 'Sistema', icon: Layers, roles: ['admin'] },
    ],
  },
]

const FABRICA: GrupoMenu[] = [{
  label: 'Fábrica',
  items: [
    { href: '/fabrica', label: 'Pedidos Confirmados', icon: ClipboardList },
    { href: '/fabrica/historico', label: 'Histórico', icon: History },
    { href: '/fabrica/orden-trabajo', label: 'Orden de trabajo', icon: ListChecks },
    { href: '/fabrica/entregas', label: 'Entregas', icon: Truck },
  ],
}]

export function menuDelRol(rol: RolMenu): GrupoMenu[] {
  if (rol === 'fabrica') return FABRICA
  return GRUPOS
    .map((g) => ({ ...g, items: g.items.filter((i) => i.roles?.includes(rol)) }))
    .filter((g) => g.items.length > 0)
}

const dentro = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`)

/** El ítem de la pantalla actual: el de la dirección más larga que coincide. */
export function hrefActivo(grupos: GrupoMenu[], pathname: string): string | null {
  let mejor: { href: string; largo: number } | null = null
  for (const item of grupos.flatMap((g) => g.items)) {
    for (const ruta of [item.href, ...(item.tambien ?? [])]) {
      if (dentro(pathname, ruta) && ruta.length > (mejor?.largo ?? 0)) mejor = { href: item.href, largo: ruta.length }
    }
  }
  return mejor?.href ?? null
}

/**
 * Centralized role-to-home-route mapping.
 * Edge-compatible: pure string operations, no server imports.
 *
 * Role mapping:
 *   admin, gerente y ventas → /hoy (lo que hay que atender, según el rol)
 *   fabrica  → /fabrica           (production/dispatch view)
 *   repartidor   → /repartidor     (mobile delivery view)
 *   distribucion → /repartidor     (clon de repartidor en esta fase)
 *   other    → /pipeline          (fallback)
 */
export function getHomeRouteByRole(role: string | null | undefined): string {
  switch (role) {
    case 'admin':
    case 'gerente':
    case 'vendedor':
    case 'agent':
    case 'rtv':
      return '/hoy'
    case 'fabrica':
      return '/fabrica'
    case 'repartidor':
    case 'distribucion':
      return '/repartidor'
    default:
      return '/pipeline'
  }
}

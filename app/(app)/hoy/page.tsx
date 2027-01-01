import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { ROLES_CON_HOY } from '@/lib/authz/roles'
import { getHomeRouteByRole } from '@/lib/auth-utils'
import HoyView from '@/components/hoy/HoyView'

export const metadata = { title: 'Hoy' }

/** Inicio de admin, gerente y ventas: lo que hay que atender hoy. */
export default async function HoyPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (!ROLES_CON_HOY.has(session.user.role)) redirect(getHomeRouteByRole(session.user.role))
  return <HoyView user={session.user} />
}

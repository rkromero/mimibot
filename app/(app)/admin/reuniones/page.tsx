import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'
import ReunionesView from '@/components/admin/reuniones/ReunionesView'

export const metadata = { title: 'Reuniones' }

/** Operación → Reuniones: las reservas de Calendly. Solo admin. */
export default async function ReunionesPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (session.user.role !== 'admin') redirect('/admin/dashboard')
  return <ReunionesView user={session.user} />
}

import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'
import FuentesView from '@/components/admin/fuentes/FuentesView'

export const metadata = { title: 'Fuentes de leads' }

/** Análisis → Fuentes de leads. Solo admin (incluye ventas). */
export default async function FuentesPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (session.user.role !== 'admin') redirect('/admin/dashboard')
  return <FuentesView />
}

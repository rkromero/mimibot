import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'
import TableroTabs from '@/components/admin/tablero/TableroTabs'
import FuentesView from '@/components/admin/fuentes/FuentesView'

export const metadata = { title: 'Fuentes de leads' }

/** Análisis → Fuentes de leads. Solo admin (incluye ventas). */
export default async function FuentesPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (session.user.role !== 'admin') redirect('/admin/dashboard')
  return (
    <div className="flex flex-col w-full h-full min-h-0">
      <TableroTabs />
      <div className="flex-1 min-h-0"><FuentesView /></div>
    </div>
  )
}

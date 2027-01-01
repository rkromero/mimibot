import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'
import TableroTabs from '@/components/admin/tablero/TableroTabs'
import TableroView from '@/components/admin/tablero/TableroView'

export const metadata = { title: 'Tablero de comando' }

/** Análisis → Tablero de comando. Solo admin (incluye gastos y resultado). */
export default async function TableroPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (session.user.role !== 'admin') redirect('/admin/dashboard')
  return (
    <div className="flex flex-col w-full h-full min-h-0">
      <TableroTabs />
      <div className="flex-1 min-h-0"><TableroView /></div>
    </div>
  )
}

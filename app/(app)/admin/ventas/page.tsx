import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'
import TableroTabs from '@/components/admin/tablero/TableroTabs'
import VentasView from '@/components/admin/ventas/VentasView'

export const metadata = { title: 'Ventas' }

/** Tablero → Ventas. Solo admin. */
export default async function VentasPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (session.user.role !== 'admin') redirect('/admin/dashboard')
  return (
    <div className="flex flex-col w-full h-full min-h-0">
      <TableroTabs />
      <VentasView />
    </div>
  )
}

import { redirect } from 'next/navigation'
import MailsView from '@/components/admin/mails/MailsView'
import { auth } from '@/lib/auth'

export const metadata = { title: 'Mails' }

/** Operación → Mails. Solo admin. */
export default async function MailsPage() {
  const session = await auth()
  if (!session) redirect('/login')
  if (session.user.role !== 'admin') redirect('/admin/dashboard')
  return <MailsView user={session.user} />
}

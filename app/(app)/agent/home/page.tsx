import { redirect } from 'next/navigation'

/** La pantalla "Mi día" pasó a ser Hoy; queda por los accesos guardados en los celulares. */
export default function AgentHomePage() {
  redirect('/hoy')
}

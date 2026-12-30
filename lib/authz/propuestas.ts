import type { Session } from 'next-auth'
import { canAccessLead } from '@/lib/authz'
import { canAccessCliente } from '@/lib/authz/clientes'
import { AuthzError } from '@/lib/errors'

/**
 * Acceso a una propuesta: el mismo que a su destinatario (cartera o
 * territorio si es de un cliente, asignación si es de un lead).
 */
export async function canAccessPropuesta(
  user: Session['user'],
  propuesta: { leadId: string | null; clienteId?: string | null },
): Promise<void> {
  if (propuesta.clienteId) return canAccessCliente(user, propuesta.clienteId)
  if (propuesta.leadId) return canAccessLead(user, propuesta.leadId)
  throw new AuthzError('No tenés acceso a esta propuesta')
}

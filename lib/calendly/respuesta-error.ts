import { NextResponse } from 'next/server'
import { toApiError } from '@/lib/errors'
import { CalendlyError } from './api'

type Propios = Partial<Record<number | 'timeout', string>>

export const ERRORES_AL_AGENDAR: Propios = {
  400: 'Calendly no aceptó la reunión. Puede que ese horario ya se haya ocupado: elegí otro.',
  timeout: 'Calendly no respondió a tiempo. Antes de probar de nuevo, fijate si la reunión ya aparece en la lista.',
}

/** Qué le decimos a la persona según lo que contestó Calendly. `propio` pisa el mensaje de un estado. */
export function respuestaError(err: unknown, propio: Propios = {}): NextResponse {
  if (err instanceof Error && err.name === 'TimeoutError') {
    console.error('[calendly]', err)
    return NextResponse.json({ error: propio.timeout ?? 'Calendly no responde. Probá de nuevo en un minuto.' }, { status: 502 })
  }
  if (err instanceof CalendlyError) {
    console.error('[calendly]', err)
    const mensajes: Record<number, string> = {
      401: 'Calendly rechazó la clave. Hay que crear una nueva y cargarla en Railway.',
      403: 'La clave de Calendly no tiene permiso para esto. Hay que crear una con más permisos y cargarla en Railway.',
      429: 'Calendly llegó a su límite de uso. El plan gratis permite crear hasta 5 reuniones por día desde el CRM.',
    }
    const error = propio[err.status] ?? mensajes[err.status] ?? 'Calendly no responde. Probá de nuevo en un minuto.'
    return NextResponse.json({ error }, { status: 502 })
  }
  const { message, status } = toApiError(err)
  return NextResponse.json({ error: message }, { status })
}

/**
 * Firma de los webhooks de Calendly: header `Calendly-Webhook-Signature` con
 * `t=<unix>,v1=<hex>`, HMAC-SHA256 de `<t>.<cuerpo crudo>` con la signing key
 * de la suscripción (CALENDLY_WEBHOOK_SIGNING_KEY).
 */
import { createHmac, timingSafeEqual } from 'crypto'

const TOLERANCIA_SEGUNDOS = 180

export function firmaCalendlyValida(
  cuerpo: string,
  header: string | null,
  clave: string,
  ahora: Date = new Date(),
): boolean {
  const partes = new Map((header ?? '').split(',').map((p) => {
    const i = p.indexOf('=')
    return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const
  }))
  const t = partes.get('t') ?? ''
  const v1 = partes.get('v1') ?? ''
  if (!clave || !/^\d+$/.test(t) || !/^[0-9a-f]{64}$/i.test(v1)) return false
  if (Math.abs(ahora.getTime() / 1000 - Number(t)) > TOLERANCIA_SEGUNDOS) return false

  const esperado = createHmac('sha256', clave).update(`${t}.${cuerpo}`).digest()
  return timingSafeEqual(esperado, Buffer.from(v1, 'hex'))
}

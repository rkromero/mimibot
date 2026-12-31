/** Arma el mail de un envío con sus enlaces de seguimiento. */
import type { mails } from '@/db/schema'
import { htmlDe } from './contenido'
import { alFinal, armarMail, type MailArmado } from './render'

export const urlBaja = (base: string, envioId: string) => `${base}/api/mails/baja/${envioId}`

export function armarEnvio(
  mail: Pick<typeof mails.$inferSelect, 'asunto' | 'previo' | 'contenido'>,
  destino: { nombre: string | null; empresa: string | null },
  envioId: string,
  base: string,
): MailArmado {
  return armarMail(
    { asunto: mail.asunto, previo: mail.previo, html: htmlDe(mail.contenido) },
    { ...destino, baseUrl: base, urlBaja: urlBaja(base, envioId), enlace: (_, n) => `${base}/api/mails/c/${envioId}/${n}` },
  )
}

/** El pixel que avisa la apertura se suma recién al mandar: la copia guardada no lo lleva. */
export const conPixel = (html: string, envioId: string, base: string) =>
  alFinal(html, `<img src="${base}/api/mails/a/${envioId}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;">`)

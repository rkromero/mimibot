import { darDeBaja, estadoBaja } from '@/lib/mails/seguimiento'

type Ctx = { params: Promise<{ token: string }> }

const pagina = (titulo: string, cuerpo: string, status = 200) =>
  new Response(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title><style>body{margin:0;background:#F2F2F0;color:#2B2E33;font:16px/1.6 Inter,Arial,sans-serif}main{max-width:460px;margin:12vh auto;padding:36px 28px;background:#fff}img{width:130px;display:block;margin-bottom:28px}h1{font-size:24px;line-height:1.3;margin:0 0 10px}p{margin:0 0 22px}button{font:600 16px Inter,Arial,sans-serif;background:#C8102E;color:#fff;border:0;padding:14px 24px;cursor:pointer}</style></head><body><main><img src="/mails/logo_rojo.png" alt="ALIPRO"><h1>${titulo}</h1>${cuerpo}</main></body></html>`, {
    status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })

const NO_EXISTE = () => pagina('No encontramos ese enlace', '<p>Respondé cualquiera de nuestros mails y te sacamos de la lista.</p>', 404)
const LISTO = () => pagina('Listo, no te escribimos más', '<p>Tu dirección ya no va a recibir estos mails. Si estás por hacer un pedido, seguimos en contacto por WhatsApp.</p>')

/** Pide confirmar: hay correos que abren todos los enlaces solos para revisarlos. */
export async function GET(_req: Request, { params }: Ctx) {
  const e = await estadoBaja((await params).token)
  if (!e) return NO_EXISTE()
  if (e.yaDeBaja) return LISTO()
  return pagina('¿No querés recibir más estos mails?', '<p>Con un clic dejás de recibir los mails de ALIPRO.</p><form method="post"><button type="submit">Darme de baja</button></form>')
}

/** También la usa el botón "Cancelar suscripción" de Gmail y otros correos. */
export async function POST(_req: Request, { params }: Ctx) {
  const e = await estadoBaja((await params).token)
  if (!e) return NO_EXISTE()
  await darDeBaja(e.email, 'baja')
  return LISTO()
}

import { NextResponse } from 'next/server'
import { aplicarAviso, firmaValida } from '@/lib/mails/seguimiento'

/** Avisos de Resend: entregado, rebotado, marcado como spam. */
export async function POST(req: Request) {
  const secreto = process.env['RESEND_WEBHOOK_SECRET']
  if (!secreto) return NextResponse.json({ error: 'Sin configurar' }, { status: 503 })
  const cuerpo = await req.text()
  const h = { id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), firma: req.headers.get('svix-signature') }
  if (!firmaValida(secreto, h, cuerpo)) return NextResponse.json({ error: 'Firma inválida' }, { status: 401 })
  let aviso: unknown
  try {
    aviso = JSON.parse(cuerpo)
  } catch {
    return NextResponse.json({ error: 'Cuerpo inválido' }, { status: 400 })
  }
  try {
    await aplicarAviso(aviso)
    return NextResponse.json({ ok: true })
  } catch (err) {
    // Con un error Resend lo vuelve a mandar más tarde
    console.error('[mails] aviso de Resend:', err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

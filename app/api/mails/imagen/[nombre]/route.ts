export const runtime = 'nodejs'

import { getObjectBuffer } from '@/lib/r2/get-object'

/** Imágenes subidas para los mails. Pública: la pide el correo de quien lo recibe. */
export async function GET(_req: Request, { params }: { params: Promise<{ nombre: string }> }) {
  const { nombre } = await params
  if (!/^[0-9a-f-]{36}\.(png|jpg)$/.test(nombre)) return new Response(null, { status: 404 })
  try {
    const { buffer } = await getObjectBuffer(`mails/${nombre}`)
    return new Response(new Uint8Array(buffer), {
      headers: { 'Content-Type': nombre.endsWith('png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

import { registrarApertura } from '@/lib/mails/seguimiento'

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

/** Imagen invisible del mail: cuando el correo la pide, el mail se abrió. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (req.method === 'GET') {
    await registrarApertura((await params).token).catch((err) => console.error('[mails] apertura:', err))
  }
  return new Response(new Uint8Array(PIXEL), { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, private' } })
}

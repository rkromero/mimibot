import { registrarClic } from '@/lib/mails/seguimiento'

/** Enlaces del mail: cuenta el clic y sigue al destino guardado en ese envío. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string; n: string }> }) {
  const { token, n } = await params
  let destino: string | null = null
  if (/^\d{1,3}$/.test(n)) {
    destino = await registrarClic(token, Number(n), req.method === 'GET').catch((err) => {
      console.error('[mails] clic:', err)
      return null
    })
  }
  return new Response(null, { status: 302, headers: { Location: destino ?? 'https://alipro.com.ar', 'Cache-Control': 'no-store' } })
}

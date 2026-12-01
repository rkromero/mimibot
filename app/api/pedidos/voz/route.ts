import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { AuthzError, ValidationError, AppError, toApiError } from '@/lib/errors'
import { transcribirAudio, transcripcionHabilitada } from '@/lib/whatsapp/transcripcion'
import { armarBorradorPorVoz } from '@/lib/pedidos/voz/service'
import { borradorEntradaSchema, type BorradorEntrada } from '@/lib/pedidos/voz/tipos'

// Claude + Whisper pueden tardar más que el default
export const maxDuration = 90

/** Quiénes pueden dictar pedidos: admin y agentes (rtv es su clon). */
const ROLES_PEDIDO_VOZ = new Set(['admin', 'agent', 'rtv'])
const AUDIO_MAX_BYTES = 10 * 1024 * 1024
const TEXTO_MAX = 2000

/**
 * POST /api/pedidos/voz — arma el borrador de un pedido a partir de un audio
 * o de texto. multipart/form-data:
 *   - audio:    archivo de audio (opcional si viene texto)
 *   - texto:    lo dictado escrito (opcional si viene audio)
 *   - borrador: JSON del pedido actual cuando es una corrección (opcional)
 * Responde { data: { transcripcion, borrador } }. No crea el pedido.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    if (!ROLES_PEDIDO_VOZ.has(session.user.role)) {
      throw new AuthzError('Tu rol no puede cargar pedidos por voz')
    }

    const form = await req.formData().catch(() => null)
    if (!form) throw new ValidationError('Formato inválido')

    let texto = typeof form.get('texto') === 'string' ? (form.get('texto') as string).trim() : ''
    const audio = form.get('audio')

    if (!texto && audio instanceof Blob && audio.size > 0) {
      if (audio.size > AUDIO_MAX_BYTES) throw new ValidationError('El audio es muy largo')
      if (!transcripcionHabilitada()) {
        throw new AppError('La transcripción de audios no está configurada', 503, 'SIN_TRANSCRIPCION')
      }
      const buffer = Buffer.from(await audio.arrayBuffer())
      const transcripto = await transcribirAudio(buffer, audio.type || 'audio/webm')
      if (!transcripto) {
        throw new AppError('No se pudo pasar el audio a texto. Probá de nuevo o escribilo', 502, 'TRANSCRIPCION_FALLO')
      }
      texto = transcripto.trim()
    }

    if (!texto) throw new ValidationError('Grabá un audio o escribí el pedido')
    if (texto.length > TEXTO_MAX) throw new ValidationError('El dictado es muy largo')

    let actual: BorradorEntrada | null = null
    const borradorRaw = form.get('borrador')
    if (typeof borradorRaw === 'string' && borradorRaw.trim()) {
      let json: unknown
      try { json = JSON.parse(borradorRaw) } catch { throw new ValidationError('Borrador inválido') }
      const parsed = borradorEntradaSchema.safeParse(json)
      if (!parsed.success) throw new ValidationError('Borrador inválido')
      actual = parsed.data
    }

    const borrador = await armarBorradorPorVoz({ user: session.user, texto, actual })
    return NextResponse.json({ data: { transcripcion: texto, borrador } })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

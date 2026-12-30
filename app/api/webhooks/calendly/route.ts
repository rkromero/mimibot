import { NextRequest, NextResponse } from 'next/server'
import { firmaCalendlyValida } from '@/lib/calendly/firma'
import { eventoCalendlySchema, procesarEventoCalendly } from '@/lib/leads/reunion'

export async function POST(req: NextRequest) {
  const clave = process.env['CALENDLY_WEBHOOK_SIGNING_KEY']?.trim()
  if (!clave) return NextResponse.json({ error: 'Calendly no configurado' }, { status: 503 })

  const cuerpo = await req.text()
  if (!firmaCalendlyValida(cuerpo, req.headers.get('calendly-webhook-signature'), clave)) {
    return NextResponse.json({ error: 'Firma inválida' }, { status: 401 })
  }

  let json: unknown
  try {
    json = JSON.parse(cuerpo)
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }
  const evento = eventoCalendlySchema.safeParse(json)
  if (!evento.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 })

  try {
    const resultado = await procesarEventoCalendly(evento.data)
    if (resultado === 'sin_lead') console.warn('[calendly] reserva sin lead asociado:', evento.data.payload.uri)
    return NextResponse.json({ ok: true, resultado })
  } catch (err) {
    // 500 para que Calendly reintente: si se pierde la reserva, el bot le escribiría igual
    console.error('[calendly] error procesando la reserva:', err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

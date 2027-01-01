import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { messages, enviosMasivos } from '@/db/schema'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { toApiError } from '@/lib/errors'
import { canAccessConversacion } from '@/lib/authz/conversaciones'
import { validateUuidParam } from '@/lib/api/validate-params'

const POR_PAGINA = 50

const addNoteSchema = z.object({
  body: z.string().min(1).max(4000),
  contentType: z.literal('internal_note'),
  conversationId: z.string().uuid(),
})

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid

    // Conversación de lead o de cliente: la autorización sigue al dueño.
    await canAccessConversacion(session.user, id)

    // De a 50, del más nuevo para atrás: `antes` es el último mensaje que ya se tiene
    const antesDe = req.nextUrl.searchParams.get('antes')
    const invalidoAntes = antesDe ? validateUuidParam(antesDe) : null
    if (invalidoAntes) return invalidoAntes
    const con = {
      attachments: true,
      sender: { columns: { id: true, name: true, avatarColor: true } },
    } as const
    const filas = await db.query.messages.findMany({
      where: and(
        eq(messages.conversationId, id),
        antesDe
          ? sql`(${messages.sentAt}, ${messages.id}) < (SELECT m.sent_at, m.id FROM messages m WHERE m.id = ${antesDe}::uuid)`
          : undefined,
      ),
      orderBy: [desc(messages.sentAt), desc(messages.id)],
      limit: POR_PAGINA + 1,
      with: con,
    })
    const msgs = filas.slice(0, POR_PAGINA).reverse()

    // Los mensajes citados que no entraron en esta página, para mostrar qué se citó
    const citadosIds = [...new Set(msgs.map((m) => m.waContextId).filter((x): x is string => !!x))]
      .filter((wa) => !msgs.some((m) => m.waMessageId === wa))
    const citados = citadosIds.length > 0
      ? await db.query.messages.findMany({
          where: and(eq(messages.conversationId, id), inArray(messages.waMessageId, citadosIds)),
          with: con,
        })
      : []

    // Mensajes que salieron de un envío masivo: se marcan con el nombre del envío
    const envioIds = [...new Set(msgs.map((m) => m.envioMasivoId).filter((x): x is string => !!x))]
    const envios = envioIds.length > 0
      ? await db.select({ id: enviosMasivos.id, nombre: enviosMasivos.nombre }).from(enviosMasivos).where(inArray(enviosMasivos.id, envioIds))
      : []
    const nombrePorEnvio = new Map(envios.map((e) => [e.id, e.nombre]))
    const data = msgs.map((m) => ({
      ...m,
      envioMasivo: m.envioMasivoId ? { id: m.envioMasivoId, nombre: nombrePorEnvio.get(m.envioMasivoId) ?? 'Envío masivo' } : null,
    }))

    return NextResponse.json({ data, citados, hayMas: filas.length > POR_PAGINA })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const invalid = validateUuidParam(id)
    if (invalid) return invalid

    await canAccessConversacion(session.user, id)

    const body: unknown = await req.json()
    const parsed = addNoteSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 })
    }

    const [msg] = await db
      .insert(messages)
      .values({
        conversationId: id,
        direction: 'outbound',
        senderType: 'agent',
        senderId: session.user.id,
        contentType: 'internal_note',
        body: parsed.data.body,
        isRead: true,
        sentAt: new Date(),
      })
      .returning()

    return NextResponse.json({ data: msg }, { status: 201 })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

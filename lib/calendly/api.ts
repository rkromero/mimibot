/**
 * Lectura de las reservas de Calendly con un token personal
 * (CALENDLY_API_TOKEN, permisos users:read y scheduled_events:read).
 *
 * Se consulta la API en vez de recibir webhooks: así entran también las
 * reservas anteriores a la conexión, no hay avisos que se puedan perder y
 * alcanza con cargar una sola clave.
 */
import { z } from 'zod'

const BASE = 'https://api.calendly.com'
const TIMEOUT_MS = 10_000
const MAX_PAGINAS = 10
const INVITADOS_EN_PARALELO = 5

export class CalendlyError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'CalendlyError'
  }
}

const fechaIso = z.string().datetime({ offset: true })

const paginaEventosSchema = z.object({
  collection: z.array(z.object({
    uri: z.string().min(1),
    status: z.string(),
    start_time: fechaIso,
    end_time: fechaIso,
    updated_at: z.string().nullish(),
    location: z.object({ join_url: z.string().nullish() }).nullish(),
  })),
  pagination: z.object({ next_page_token: z.string().nullish() }).nullish(),
})

const invitadosSchema = z.object({
  collection: z.array(z.object({
    uri: z.string().min(1),
    status: z.string(),
    name: z.string().nullish(),
    email: z.string().nullish(),
    rescheduled: z.boolean().nullish(),
    old_invitee: z.string().nullish(),
    questions_and_answers: z
      .array(z.object({ question: z.string().nullish(), answer: z.string().nullish() }))
      .nullish(),
    tracking: z.object({ utm_content: z.string().nullish() }).nullish(),
    cancellation: z.object({ reason: z.string().nullish(), canceler_type: z.string().nullish() }).nullish(),
  })),
})

type Evento = z.infer<typeof paginaEventosSchema>['collection'][number]
type Invitado = z.infer<typeof invitadosSchema>['collection'][number]

export type Reserva = {
  /** Identifica la reserva de una persona: al cambiar el horario, Calendly crea otra. */
  uri: string
  estado: 'activa' | 'cancelada' | 'reprogramada'
  inicio: string
  fin: string
  meet: string | null
  nombre: string | null
  email: string | null
  respuestas: { pregunta: string; respuesta: string }[]
  /** Id del lead, si llegó desde el link de la web. */
  leadId: string | null
  /** Reserva a la que reemplaza, si cambió el horario. */
  anteriorUri: string | null
  motivo: string | null
  canceloElEquipo: boolean
}

const token = () => process.env['CALENDLY_API_TOKEN']?.trim() || null
export const calendlyConectado = () => token() !== null

async function pedir(ruta: string, params: Record<string, string> = {}): Promise<unknown> {
  const clave = token()
  if (!clave) throw new CalendlyError('Calendly no está conectado', 503)
  const url = new URL(ruta, BASE)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${clave}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!res.ok) throw new CalendlyError(`Calendly respondió ${res.status}`, res.status)
  return res.json()
}

let usuario: { clave: string; uri: string } | null = null
async function uriUsuario(): Promise<string> {
  const clave = token() ?? ''
  if (usuario?.clave !== clave) {
    const { resource } = z.object({ resource: z.object({ uri: z.string().min(1) }) }).parse(await pedir('/users/me'))
    usuario = { clave, uri: resource.uri }
  }
  return usuario.uri
}

/** Los invitados solo se vuelven a pedir si el evento cambió (el plan gratis permite 50 consultas por minuto). */
const cacheInvitados = new Map<string, { version: string; invitados: Invitado[] }>()

async function invitadosDe(evento: Evento): Promise<Invitado[]> {
  const version = `${evento.status}|${evento.updated_at ?? ''}`
  const guardado = cacheInvitados.get(evento.uri)
  if (guardado?.version === version) return guardado.invitados
  const id = evento.uri.split('/').pop()!
  const { collection } = invitadosSchema.parse(
    await pedir(`/scheduled_events/${encodeURIComponent(id)}/invitees`, { count: '100' }),
  )
  cacheInvitados.set(evento.uri, { version, invitados: collection })
  return collection
}

/** Solo links https: se muestran como enlace en el CRM. */
const linkSeguro = (url: string | null | undefined) => (url && /^https:\/\//i.test(url) ? url : null)

function aReserva(evento: Evento, i: Invitado): Reserva {
  const activa = evento.status === 'active' && i.status === 'active'
  return {
    uri: i.uri,
    estado: activa ? 'activa' : i.rescheduled ? 'reprogramada' : 'cancelada',
    inicio: new Date(evento.start_time).toISOString(),
    fin: new Date(evento.end_time).toISOString(),
    meet: linkSeguro(evento.location?.join_url),
    nombre: i.name?.trim() || null,
    email: i.email?.trim().toLowerCase() || null,
    respuestas: (i.questions_and_answers ?? []).flatMap((q) =>
      q.answer?.trim() ? [{ pregunta: q.question?.trim() ?? '', respuesta: q.answer.trim() }] : []),
    leadId: i.tracking?.utm_content ?? null,
    anteriorUri: i.old_invitee ?? null,
    motivo: i.cancellation?.reason?.trim() || null,
    canceloElEquipo: i.cancellation?.canceler_type === 'host',
  }
}

/** Todas las reservas que empiezan en el rango, activas y canceladas, por fecha. */
export async function listarReservas(desde: Date, hasta: Date): Promise<Reserva[]> {
  const filtro = {
    user: await uriUsuario(),
    min_start_time: desde.toISOString(),
    max_start_time: hasta.toISOString(),
    sort: 'start_time:asc',
    count: '100',
  }
  const eventos: Evento[] = []
  let pagina: string | null | undefined
  for (let n = 0; n < MAX_PAGINAS; n++) {
    const r = paginaEventosSchema.parse(
      await pedir('/scheduled_events', pagina ? { ...filtro, page_token: pagina } : filtro),
    )
    eventos.push(...r.collection)
    pagina = r.pagination?.next_page_token
    if (!pagina) break
  }

  const reservas: Reserva[] = []
  for (let n = 0; n < eventos.length; n += INVITADOS_EN_PARALELO) {
    const lote = eventos.slice(n, n + INVITADOS_EN_PARALELO)
    const invitados = await Promise.all(lote.map(invitadosDe))
    lote.forEach((evento, k) => reservas.push(...invitados[k]!.map((i) => aReserva(evento, i))))
  }
  return reservas
}

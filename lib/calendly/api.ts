/**
 * Reservas de Calendly con un token personal
 * (CALENDLY_API_TOKEN). Permisos: users:read, scheduled_events:write (incluye
 * leer; sirve para crear y cancelar) y event_types:read (horarios libres). Con
 * scheduled_events:read solo se ven las reuniones.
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
    tracking: z.object({
      utm_content: z.string().nullish(), utm_source: z.string().nullish(), utm_term: z.string().nullish(),
    }).nullish(),
    cancellation: z.object({ reason: z.string().nullish(), canceler_type: z.string().nullish() }).nullish(),
  })),
})

type Evento = z.infer<typeof paginaEventosSchema>['collection'][number]
type Invitado = z.infer<typeof invitadosSchema>['collection'][number]

export type Reserva = {
  /** Identifica la reserva de una persona: al cambiar el horario, Calendly crea otra. */
  uri: string
  /** Id del evento en Calendly, para cancelarlo. */
  eventoId: string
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
  /** La cargó el equipo desde el CRM. */
  desdeCrm: boolean
}

export type Pregunta = { texto: string; posicion: number; obligatoria: boolean; opciones: string[] }
export type TipoReunion = { uri: string; preguntas: Pregunta[] }
export type NuevaReunion = {
  inicio: string
  nombre: string
  email: string
  respuestas: { pregunta: string; respuesta: string; posicion: number }[]
  /** Reserva a la que reemplaza, si es un cambio de horario. */
  anteriorUri?: string
  leadId?: string
}

const LINK_AGENDA = 'https://calendly.com/alipro/reunion'
const ORIGEN_CRM = 'crm'

const token = () => process.env['CALENDLY_API_TOKEN']?.trim() || null
export const calendlyConectado = () => token() !== null

async function pedir(ruta: string, params: Record<string, string> = {}, cuerpo?: unknown): Promise<unknown> {
  const clave = token()
  if (!clave) throw new CalendlyError('Calendly no está conectado', 503)
  const url = new URL(ruta, BASE)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const res = await fetch(url, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${clave}`, ...(cuerpo !== undefined && { 'Content-Type': 'application/json' }) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!res.ok) {
    const detalle = (await res.text().catch(() => '')).slice(0, 500)
    throw new CalendlyError(`Calendly respondió ${res.status} en ${ruta}: ${detalle}`, res.status)
  }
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

const idDe = (uri: string) => uri.split('/').pop()!

/** Los invitados solo se vuelven a pedir si el evento cambió (el plan gratis permite 50 consultas por minuto). */
const cacheInvitados = new Map<string, { version: string; invitados: Invitado[] }>()

async function invitadosDe(evento: Evento): Promise<Invitado[]> {
  const version = `${evento.status}|${evento.updated_at ?? ''}`
  const guardado = cacheInvitados.get(evento.uri)
  if (guardado?.version === version) return guardado.invitados
  const { collection } = invitadosSchema.parse(
    await pedir(`/scheduled_events/${encodeURIComponent(idDe(evento.uri))}/invitees`, { count: '100' }),
  )
  cacheInvitados.set(evento.uri, { version, invitados: collection })
  return collection
}

/** Solo links https: se muestran como enlace en el CRM. */
const linkSeguro = (url: string | null | undefined) => (url && /^https:\/\//i.test(url) ? url : null)

function aReserva(evento: Evento, i: Invitado): Reserva {
  const desdeCrm = i.tracking?.utm_source === ORIGEN_CRM
  const activa = evento.status === 'active' && i.status === 'active'
  return {
    uri: i.uri,
    eventoId: idDe(evento.uri),
    estado: activa ? 'activa' : i.rescheduled ? 'reprogramada' : 'cancelada',
    inicio: new Date(evento.start_time).toISOString(),
    fin: new Date(evento.end_time).toISOString(),
    meet: linkSeguro(evento.location?.join_url),
    nombre: i.name?.trim() || null,
    email: i.email?.trim().toLowerCase() || null,
    respuestas: (i.questions_and_answers ?? []).flatMap((q) =>
      q.answer?.trim() ? [{ pregunta: q.question?.trim() ?? '', respuesta: q.answer.trim() }] : []),
    leadId: i.tracking?.utm_content ?? null,
    anteriorUri: i.old_invitee ?? (desdeCrm ? i.tracking?.utm_term : null) ?? null,
    motivo: i.cancellation?.reason?.trim() || null,
    canceloElEquipo: i.cancellation?.canceler_type === 'host',
    desdeCrm,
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
  // Las que se cambian desde el CRM figuran en Calendly como canceladas
  const reemplazadas = new Set(reservas.map((r) => r.anteriorUri))
  return reservas.map((r) => (r.estado === 'cancelada' && reemplazadas.has(r.uri) ? { ...r, estado: 'reprogramada' } : r))
}

/** La reserva activa de una persona en un evento. */
export async function buscarReserva(eventoId: string, uri: string): Promise<{ nombre: string; email: string } | null> {
  const { collection } = invitadosSchema.parse(
    await pedir(`/scheduled_events/${encodeURIComponent(eventoId)}/invitees`, { count: '100' }),
  )
  const i = collection.find((x) => x.uri === uri && x.status === 'active')
  return i?.email ? { nombre: i.name?.trim() || i.email, email: i.email } : null
}

const tiposSchema = z.object({
  collection: z.array(z.object({
    uri: z.string().min(1),
    scheduling_url: z.string(),
    locations: z.array(z.object({ kind: z.string() })).nullish(),
    custom_questions: z.array(z.object({
      name: z.string(),
      position: z.number(),
      enabled: z.boolean(),
      required: z.boolean(),
      answer_choices: z.array(z.string()).nullish(),
    })).nullish(),
  })),
})

/** La reunión del link público; es la única que se carga desde el CRM. */
async function buscarTipo() {
  const { collection } = tiposSchema.parse(await pedir('/event_types', { user: await uriUsuario(), active: 'true', count: '100' }))
  const tipo = collection.find((t) => t.scheduling_url.replace(/\/$/, '') === LINK_AGENDA)
  if (!tipo) throw new CalendlyError(`No existe la reunión ${LINK_AGENDA}`, 404)
  return tipo
}

export async function tipoReunion(): Promise<TipoReunion> {
  const tipo = await buscarTipo()
  return {
    uri: tipo.uri,
    preguntas: (tipo.custom_questions ?? []).filter((q) => q.enabled).sort((a, b) => a.position - b.position).map((q) => ({
      texto: q.name, posicion: q.position, obligatoria: q.required, opciones: q.answer_choices ?? [],
    })),
  }
}

/** Horarios libres entre dos momentos (Calendly acepta hasta 31 días y solo a futuro). */
export async function horariosLibres(tipoUri: string, desde: Date, hasta: Date): Promise<string[]> {
  const inicio = new Date(Math.max(desde.getTime(), Date.now() + 60_000))
  if (inicio >= hasta) return []
  const { collection } = z.object({ collection: z.array(z.object({ status: z.string(), start_time: fechaIso })) }).parse(
    await pedir('/event_type_available_times', {
      event_type: tipoUri, start_time: inicio.toISOString(), end_time: hasta.toISOString(),
    }),
  )
  return collection.filter((h) => h.status === 'available').map((h) => new Date(h.start_time).toISOString()).sort()
}

/** Calendly le manda la invitación por mail, igual que si la persona reservara en la página. */
export async function crearReunion(r: NuevaReunion): Promise<void> {
  const tipo = await buscarTipo()
  const lugar = tipo.locations?.[0]?.kind
  await pedir('/invitees', {}, {
    event_type: tipo.uri,
    start_time: new Date(r.inicio).toISOString(),
    invitee: { name: r.nombre, email: r.email, timezone: 'America/Argentina/Buenos_Aires' },
    ...(lugar && { location: { kind: lugar } }),
    questions_and_answers: r.respuestas.map((q) => ({ question: q.pregunta, answer: q.respuesta, position: q.posicion })),
    tracking: {
      utm_source: ORIGEN_CRM,
      ...(r.anteriorUri && { utm_term: r.anteriorUri }),
      ...(r.leadId && { utm_content: r.leadId }),
    },
  })
}

/** Calendly rechaza la cancelación si el motivo está vacío. */
export const MOTIVO_POR_DEFECTO = 'Tuvimos que cancelar esta reunión.'

/** Calendly le avisa por mail a la persona, con el motivo. */
export async function cancelarReunion(eventoId: string, motivo: string): Promise<void> {
  await pedir(`/scheduled_events/${encodeURIComponent(eventoId)}/cancellation`, {}, { reason: motivo.trim() || MOTIVO_POR_DEFECTO })
}

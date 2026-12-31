/** Reglas puras de las cadenas: qué paso sigue y cuándo. Sin base de datos. */
import { estaEnHorarioPermitido } from '@/lib/followup/indagacion'
import { fechaISO_AR } from '@/lib/dates'

export const DIA_MS = 86_400_000

export type Paso = { mailId: string; dia: number }
export type Avance = { inicioAt: Date; ultimoDia: number | null; ultimoEnvioAt: Date | null }

/**
 * Próximo paso y desde cuándo puede salir, o null si la cadena terminó.
 * Se cuenta desde el último mail que salió y no desde el inicio: si la cadena
 * estuvo en pausa, al volver no salen juntos todos los atrasados.
 */
export function proximoPaso(pasos: Paso[], avance: Avance, yaRecibidos: ReadonlySet<string>): (Paso & { desde: Date }) | null {
  const { ultimoDia, ultimoEnvioAt, inicioAt } = avance
  const paso = [...pasos]
    .sort((a, b) => a.dia - b.dia)
    .find((p) => !yaRecibidos.has(p.mailId) && (ultimoDia === null || p.dia >= ultimoDia))
  if (!paso) return null
  const desde = ultimoEnvioAt && ultimoDia !== null
    // Nunca dos mails de la cadena el mismo día
    ? new Date(ultimoEnvioAt.getTime() + Math.max(1, paso.dia - ultimoDia) * DIA_MS)
    : new Date(inicioAt.getTime() + paso.dia * DIA_MS)
  return { ...paso, desde }
}

export type VentanaEnvio = { horaDesde: number; horaHasta: number; finDeSemana: boolean }

/** ¿Se puede mandar en este momento? Hora y día de Argentina. */
export function enVentana(ahora: Date, v: VentanaEnvio): boolean {
  if (!estaEnHorarioPermitido(ahora, { desde: v.horaDesde, hasta: v.horaHasta })) return false
  if (v.finDeSemana) return true
  const dia = new Date(`${fechaISO_AR(ahora)}T12:00:00Z`).getUTCDay()
  return dia !== 0 && dia !== 6
}

export const normalizarEmail = (e: string | null | undefined): string => (e ?? '').trim().toLowerCase()

/** Suficiente para no gastar un envío en algo que seguro rebota. */
export const emailValido = (e: string): boolean => /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(e)

export const ESTADOS_SALIDOS = ['enviado', 'entregado', 'rebotado', 'spam'] as const

export const CAMBIO_ARQUETIPO = 'Cambió el arquetipo'
export const LEAD_CERRADO = 'Lead cerrado'

export type CadenaRegla = { id: string; disparador: string; arquetipos: string[] }
export type InscripcionPrevia = { cadena: CadenaRegla; estado: string; motivo: string | null }

/**
 * Cómo entra solo un lead a la cadena de su arquetipo, según por dónde pasó:
 * nunca estuvo en una (nueva), viene de otra porque le cambiaron el arquetipo
 * (cambio) o vuelve a una que dejó por eso mismo o por haberse perdido
 * (retomar). Null = no entra: está en una, ya la terminó o salió por otro motivo.
 */
export function modoEntrada(cadena: CadenaRegla, previas: InscripcionPrevia[], arquetipo: string): 'nueva' | 'cambio' | 'retomar' | null {
  if (previas.some((p) => p.estado === 'activa' || p.estado === 'pausada')) return null
  const suyas = previas.filter((p) => p.cadena.disparador === cadena.disparador)
  if (cadena.disparador === 'compra') return suyas.length ? null : 'nueva'
  const puedeSeguir = suyas.every((p) =>
    p.motivo === CAMBIO_ARQUETIPO
    // Se reabrió, o ahora está perdido por un motivo que sigue con mails
    || p.motivo === LEAD_CERRADO
    // Terminó la de su arquetipo anterior: el nuevo tiene la suya
    || (p.cadena.id !== cadena.id && p.estado === 'terminada' && p.cadena.arquetipos.length > 0 && !p.cadena.arquetipos.includes(arquetipo)))
  if (!puedeSeguir) return null
  if (suyas.some((p) => p.cadena.id === cadena.id)) return 'retomar'
  return suyas.length ? 'cambio' : 'nueva'
}

/**
 * Desde dónde sigue un lead que cambia de cadena o vuelve a una. Con más de un
 * día de propuesta se saltea la bienvenida ("Hoy te enviamos la propuesta"), y
 * entre el último mail que recibió y el próximo pasa al menos un día.
 */
export function avanceAlCambiar(
  pasos: Paso[],
  previo: Avance | null,
  o: { propuestaAt: Date | null; ultimoMailAt: Date | null; ahora: Date },
): Avance {
  const { ahora, ultimoMailAt } = o
  if (previo && previo.ultimoDia !== null) {
    if (!previo.ultimoEnvioAt) return { ...previo, ultimoEnvioAt: ultimoMailAt }
    const sig = proximoPaso(pasos.filter((p) => p.dia > previo.ultimoDia!), previo, new Set())
    if (!sig || !ultimoMailAt || sig.desde.getTime() >= ultimoMailAt.getTime() + DIA_MS) return previo
    const espera = Math.max(1, sig.dia - previo.ultimoDia)
    return { ...previo, ultimoEnvioAt: new Date(ultimoMailAt.getTime() + (1 - espera) * DIA_MS) }
  }
  const segundo = [...pasos].sort((a, b) => a.dia - b.dia)[1]
  const vieja = o.propuestaAt !== null && ahora.getTime() - o.propuestaAt.getTime() > DIA_MS
  if (!vieja || !segundo) return { inicioAt: ahora, ultimoDia: null, ultimoEnvioAt: null }
  return { inicioAt: new Date(ahora.getTime() - segundo.dia * DIA_MS), ultimoDia: segundo.dia, ultimoEnvioAt: ultimoMailAt }
}

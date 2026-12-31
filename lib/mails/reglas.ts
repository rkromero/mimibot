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

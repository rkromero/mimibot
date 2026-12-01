/**
 * Seguimiento automático después de enviar una propuesta (cotización).
 *
 * Reglas puras (sin base de datos) para decidir CUÁNDO mandarlo y QUÉ texto
 * sale. La parte que toca la base está en `engine.ts`.
 *
 * La ventana de 24 hs de WhatsApp se cuenta desde el último mensaje del
 * cliente, no desde la propuesta. Por eso el seguimiento se programa a
 * N horas (23 por defecto) del último mensaje del cliente: es el último
 * momento seguro para mandar texto libre sin plantilla.
 */
import { primerNombre } from '@/lib/whatsapp/variables'

export const MENSAJE_SEGUIMIENTO_PROPUESTA_DEFAULT =
  'Hola {{1}}, {{2}} de ALIPRO. Te escribo por la cotización que te mandé. Pudiste verla? Cualquier duda me decís y lo vemos.'

const HORA_MS = 60 * 60 * 1000

export type PlanSeguimientoPropuesta = {
  enviarAt: Date
  /** true: cae dentro de la ventana de 24 hs → sale como texto libre. false: va a necesitar plantilla. */
  dentroVentana: boolean
}

/**
 * Cuándo mandar el seguimiento.
 * - Hay último mensaje del cliente y (último + horas) queda al menos `minimoHoras` en el futuro:
 *   se manda ahí, dentro de la ventana.
 * - Si no (el cliente nunca escribió, o hace demasiado que no escribe): se manda
 *   `fallbackHoras` después de la propuesta, y va a salir por plantilla.
 */
export function calcularEnvioSeguimientoPropuesta(params: {
  ahora: Date
  ultimoMensajeClienteAt: Date | null
  horasDesdeUltimoMensaje: number
  minimoHoras?: number
  fallbackHoras?: number
}): PlanSeguimientoPropuesta {
  const { ahora, ultimoMensajeClienteAt } = params
  const horas = Math.max(1, Math.min(params.horasDesdeUltimoMensaje, 23.5))
  const minimo = (params.minimoHoras ?? 1) * HORA_MS
  const fallback = (params.fallbackHoras ?? 22) * HORA_MS

  if (ultimoMensajeClienteAt) {
    const enVentana = new Date(ultimoMensajeClienteAt.getTime() + horas * HORA_MS)
    if (enVentana.getTime() - ahora.getTime() >= minimo) {
      return { enviarAt: enVentana, dentroVentana: true }
    }
  }
  return { enviarAt: new Date(ahora.getTime() + fallback), dentroVentana: false }
}

/**
 * Texto final del seguimiento: {{1}} = primer nombre del cliente, {{2}} = nombre del vendedor.
 * Sin vendedor conocido, firma "el equipo".
 */
export function renderMensajeSeguimientoPropuesta(
  plantilla: string | null | undefined,
  datos: { clienteNombre?: string | null; vendedorNombre?: string | null },
): string {
  const base = plantilla?.trim() || MENSAJE_SEGUIMIENTO_PROPUESTA_DEFAULT
  const nombre = primerNombre(datos.clienteNombre)
  const vendedor = datos.vendedorNombre?.trim() || 'el equipo'
  return base
    .replace(/\{\{1\}\}/g, nombre)
    .replace(/\{\{2\}\}/g, vendedor)
    // "Hola , ..." cuando no hay nombre
    .replace(/Hola\s*,/g, 'Hola,')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * ¿Este envío/registro de la propuesta debe programar el seguimiento (y mover
 * el lead a "Propuesta enviada")? Volver a bajar el PDF de una propuesta que
 * ya salió (p. ej. para chequear un número mientras se charla) no es un envío
 * nuevo: no hay que volver a preguntarle al cliente si la vio.
 */
export function envioDisparaSeguimiento(params: {
  via: 'descarga' | 'whatsapp' | 'email'
  yaEstabaEnviada: boolean
}): boolean {
  if (params.via === 'descarga' && params.yaEstabaEnviada) return false
  return true
}

/**
 * Red de seguridad al momento de mandar el seguimiento: devuelve el motivo
 * para NO mandarlo, o null si corresponde mandarlo.
 * - El cliente ya escribió después de que se programó → la charla siguió,
 *   preguntarle "¿pudiste verla?" queda fuera de contexto.
 * - El lead ya no está en "Propuesta enviada" (lo avanzaron a muestra,
 *   llamada, etc.) → el vendedor ya retomó el trato.
 * `enEtapaPropuesta` en null significa que no se pudo determinar la etapa
 * (p. ej. la borraron del pipeline) y no se usa como criterio.
 */
export function motivoParaOmitirSeguimientoPropuesta(params: {
  mensajesDelClienteDesdeProgramado: number
  enEtapaPropuesta: boolean | null
  botApagadoAMano?: boolean
}): string | null {
  if (params.botApagadoAMano) return MOTIVO_BOT_APAGADO_A_MANO
  if (params.mensajesDelClienteDesdeProgramado > 0) return 'el cliente ya respondió después de la propuesta'
  if (params.enEtapaPropuesta === false) return 'el lead ya no está en "Propuesta enviada"'
  return null
}

export const MOTIVO_BOT_APAGADO_A_MANO = 'el bot está apagado a mano en esta conversación'

/**
 * "Bot OFF" apagado por una persona, no por el bot al calificar. Cuando el bot
 * termina de calificar apaga `botEnabled` y prende `botQualified`; si alguien
 * lo apagó antes de eso, el lead queda con los dos en false. En esas
 * conversaciones el vendedor pidió que no haya automatismos: tampoco sale el
 * seguimiento de propuesta.
 */
export function botApagadoAMano(lead: { botEnabled: boolean; botQualified: boolean }): boolean {
  return !lead.botEnabled && !lead.botQualified
}

/** La plantilla del seguimiento habla de "ayer" (la aprobada en Meta dice "la cotización que te mandé ayer"). */
export function plantillaDiceAyer(texto: string | null | undefined): boolean {
  return /\bayer\b/i.test(texto ?? '')
}

/** Días calendario (hora Argentina) entre dos instantes: mismo día = 0, ayer = 1. */
export function diasCalendarioAR(desde: Date, hasta: Date): number {
  const dia = (d: Date) => Math.floor((d.getTime() - 3 * HORA_MS) / (24 * HORA_MS))
  return dia(hasta) - dia(desde)
}

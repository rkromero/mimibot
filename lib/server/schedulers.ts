/**
 * Schedulers internos del server (solo runtime Node; lo carga
 * instrumentation.ts al arrancar).
 *
 * 1. Red de seguridad del bot: cada 30 s responde los leads cuya espera
 *    (Ajustes → Bot → segundos antes de responder) venció y quedaron sin
 *    timer en memoria, típicamente por un reinicio del server en el medio.
 *
 * 2. Programador de seguimientos: cada 5 minutos procesa los seguimientos
 *    vencidos (POST /api/followup/process hace lo mismo a mano o desde un
 *    cron externo). Sin esto, en Railway no hay nada que dispare los
 *    seguimientos automáticos (propuesta enviada, estancamiento, sin
 *    respuesta) y los recordatorios de seña de las proformas sin pago (ver
 *    lib/followup/sena.engine.ts). Se desactiva con FOLLOWUP_SCHEDULER=off (por ejemplo si se
 *    configura un cron externo, para no procesar dos veces).
 *
 * 3. Envíos masivos de plantillas: cada minuto arranca los envíos programados
 *    vencidos y retoma los que quedaron a medias por un reinicio.
 *
 * 4. Plantillas de WhatsApp: cada 30 minutos sincroniza estado y categoría con
 *    Meta, así las que Meta aprueba (p. ej. los reemplazos de utilidad de
 *    lib/whatsapp/reemplazos.ts) se empiezan a usar sin tocar Sincronizar.
 *
 * 5. Reuniones de Calendly: cada 2 minutos lee las reservas y las pasa a los
 *    leads. Sin CALENDLY_API_TOKEN no hace nada.
 *
 * 6. Mails (lib/mails): cada minuto suma leads a las cadenas y manda lo que
 *    toca. Con el interruptor de Operación → Mails apagado no hace nada.
 *
 * Los handles quedan en globalThis para no duplicarlos con el hot reload de dev.
 */
import { retomarTurnosBotPendientes } from '@/lib/claude/bot-debounce'
import { processFollowUps } from '@/lib/followup/engine'
import { procesarRecordatoriosSena } from '@/lib/followup/sena.engine'
import { procesarClientesSinRespuesta } from '@/lib/followup/sin-respuesta.engine'
import { procesarEnviosMasivosPendientes } from '@/lib/envios-masivos/procesar'
import { calendlyConectado } from '@/lib/calendly/api'
import { sincronizarReservas } from '@/lib/leads/reunion'
import { procesarMails } from '@/lib/mails/motor'
import { sincronizarPlantillas } from '@/lib/whatsapp/templates-sync'

const INTERVALO_FOLLOWUP_MS = 5 * 60 * 1000
const INTERVALO_BOT_MS = 30 * 1000
const INTERVALO_ENVIOS_MS = 60 * 1000
const INTERVALO_PLANTILLAS_MS = 30 * 60 * 1000
const INTERVALO_MAILS_MS = 60 * 1000
const INTERVALO_REUNIONES_MS = 2 * 60 * 1000

declare global {
  // eslint-disable-next-line no-var
  var __followupScheduler: NodeJS.Timeout | undefined
  // eslint-disable-next-line no-var
  var __botPendientesScheduler: NodeJS.Timeout | undefined
  // eslint-disable-next-line no-var
  var __enviosMasivosScheduler: NodeJS.Timeout | undefined
  // eslint-disable-next-line no-var
  var __plantillasScheduler: NodeJS.Timeout | undefined
  // eslint-disable-next-line no-var
  var __reunionesScheduler: NodeJS.Timeout | undefined
  // eslint-disable-next-line no-var
  var __mailsScheduler: NodeJS.Timeout | undefined
}

export function registrarSchedulers(): void {
  if (!globalThis.__botPendientesScheduler) {
    const tickBot = async () => {
      try {
        const n = await retomarTurnosBotPendientes()
        if (n > 0) console.log(`[bot] respuestas pendientes retomadas: ${n}`)
      } catch (err) {
        console.error('[bot] scheduler error:', err)
      }
    }
    setTimeout(() => void tickBot(), 20_000)
    globalThis.__botPendientesScheduler = setInterval(() => void tickBot(), INTERVALO_BOT_MS)
  }

  if (!globalThis.__enviosMasivosScheduler) {
    const tickEnvios = async () => {
      try {
        const r = await procesarEnviosMasivosPendientes()
        if (r.procesados > 0) console.log(`[envios-masivos] envíos procesados: ${r.procesados}`)
      } catch (err) {
        console.error('[envios-masivos] scheduler error:', err)
      }
    }
    setTimeout(() => void tickEnvios(), 45_000)
    globalThis.__enviosMasivosScheduler = setInterval(() => void tickEnvios(), INTERVALO_ENVIOS_MS)
  }

  if (!globalThis.__plantillasScheduler) {
    const tickPlantillas = async () => {
      try {
        const r = await sincronizarPlantillas(null)
        if (r.imported > 0 || r.deleted > 0) console.log(`[plantillas] sincronizadas: ${r.synced}, importadas: ${r.imported}, borradas: ${r.deleted}`)
      } catch (err) {
        console.error('[plantillas] sincronización con Meta:', err)
      }
    }
    setTimeout(() => void tickPlantillas(), 90_000)
    globalThis.__plantillasScheduler = setInterval(() => void tickPlantillas(), INTERVALO_PLANTILLAS_MS)
  }

  if (!globalThis.__reunionesScheduler && calendlyConectado()) {
    const tickReuniones = async () => {
      try {
        const n = await sincronizarReservas()
        if (n > 0) console.log(`[calendly] reuniones actualizadas: ${n}`)
      } catch (err) {
        console.error('[calendly] no se pudieron leer las reservas:', err)
      }
    }
    setTimeout(() => void tickReuniones(), 15_000)
    globalThis.__reunionesScheduler = setInterval(() => void tickReuniones(), INTERVALO_REUNIONES_MS)
  }

  if (!globalThis.__mailsScheduler) {
    const tickMails = async () => {
      try {
        const r = await procesarMails()
        if (r.enviados > 0) console.log(`[mails] enviados: ${r.enviados}`)
      } catch (err) {
        console.error('[mails] scheduler error:', err)
      }
    }
    setTimeout(() => void tickMails(), 60_000)
    globalThis.__mailsScheduler = setInterval(() => void tickMails(), INTERVALO_MAILS_MS)
  }

  if (process.env['FOLLOWUP_SCHEDULER'] === 'off') return
  if (globalThis.__followupScheduler) return

  const tick = async () => {
    try {
      const r = await processFollowUps()
      if (r.processed > 0 || r.errors > 0) {
        console.log(`[followup] procesados: ${r.processed}, errores: ${r.errors}`)
      }
    } catch (err) {
      console.error('[followup] scheduler error:', err)
    }
    try {
      const n = await procesarRecordatoriosSena()
      if (n > 0) console.log(`[followup] recordatorios de seña enviados: ${n}`)
    } catch (err) {
      console.error('[followup] recordatorios de seña:', err)
    }
    try {
      const n = await procesarClientesSinRespuesta()
      if (n > 0) console.log(`[followup] avisos de cliente sin respuesta: ${n}`)
    } catch (err) {
      console.error('[followup] avisos de cliente sin respuesta:', err)
    }
  }

  // Primer tick a los 30 s (deja levantar la app) y después cada 5 minutos
  setTimeout(() => void tick(), 30_000)
  globalThis.__followupScheduler = setInterval(() => void tick(), INTERVALO_FOLLOWUP_MS)
}

/**
 * Motor del recordatorio de recompra (reglas en recompra.ts). Lo corre el
 * scheduler de seguimientos: por cada cliente con compras, si ya le toca el
 * aviso deja una tarea de llamada al vendedor y le manda un push. Una tarea
 * por aviso; si el cliente repone, la tarea pendiente se da por cumplida.
 */
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actividadesCliente, conversations } from '@/db/schema'
import { formatFechaAR, todayStrAR } from '@/lib/dates'
import { OFFSET_ARGENTINA_HORAS } from '@/lib/followup/indagacion'
import { enviarPushAUsuarios } from '@/lib/push/web-push'
import { DIAS_MAX_SIN_COMPRA, TITULO_RECOMPRA, avisoRecompraVigente, type AvisoRecompra } from './recompra'

type FilaCliente = {
  cliente_id: string
  nombre: string
  vendedor_id: string | null
  fechas: string[]
}

function horaAR(d: Date): number {
  return new Date(d.getTime() + OFFSET_ARGENTINA_HORAS * 3600_000).getUTCHours()
}

export function notaRecompra(aviso: AvisoRecompra): string {
  const ultima = `Último pedido: ${formatFechaAR(aviso.ultimaCompra)}.`
  const ritmo = aviso.ritmoDias && aviso.proximaCompra
    ? ` Suele comprar cada ${aviso.ritmoDias} días: le tocaría el ${formatFechaAR(aviso.proximaCompra)}.`
    : ' Todavía no hay ritmo de compra (un solo pedido): se avisa cada 15 días.'
  return `${ultima}${ritmo} Llamalo y ofrecele reponer.`
}

export async function procesarRecordatoriosRecompra(ahora: Date = new Date()): Promise<number> {
  const config = await db.query.followUpConfig.findFirst()
  const h = horaAR(ahora)
  if (h < (config?.horarioDesde ?? 8) || h >= (config?.horarioHasta ?? 22)) return 0

  const hoy = todayStrAR()
  // Ventas que cuentan como compra (las muestras y los cancelados no), en día de Argentina.
  const filas = await db.execute<FilaCliente>(sql`
    SELECT c.id AS cliente_id,
           trim(coalesce(nullif(c.empresa, ''), c.nombre || ' ' || c.apellido)) AS nombre,
           coalesce(c.asignado_a, (
             SELECT p2.vendedor_id FROM pedidos p2
             WHERE p2.cliente_id = c.id AND p2.deleted_at IS NULL
             ORDER BY p2.fecha DESC LIMIT 1
           )) AS vendedor_id,
           array_agg(DISTINCT to_char(p.fecha + ${`${OFFSET_ARGENTINA_HORAS} hours`}::interval, 'YYYY-MM-DD')) AS fechas
    FROM clientes c
    JOIN pedidos p ON p.cliente_id = c.id
    WHERE c.deleted_at IS NULL AND p.deleted_at IS NULL AND p.tipo = 'venta'
      AND p.estado IN ('confirmado', 'listo_para_repartir', 'en_reparto', 'entregado')
    GROUP BY c.id
    HAVING max(p.fecha) > now() - ${`${DIAS_MAX_SIN_COMPRA} days`}::interval
  `)

  let creados = 0
  for (const f of Array.from(filas as Iterable<FilaCliente>)) {
    try {
      if (await avisarSiCorresponde(f, hoy)) creados++
    } catch (err) {
      console.error('[recompra] error con el cliente', f.cliente_id, err)
    }
  }
  return creados
}

async function avisarSiCorresponde(f: FilaCliente, hoy: string): Promise<boolean> {
  if (!f.vendedor_id) return false
  const aviso = avisoRecompraVigente(f.fechas, hoy)
  if (!aviso) return false

  const previas = await db.query.actividadesCliente.findMany({
    where: and(eq(actividadesCliente.clienteId, f.cliente_id), eq(actividadesCliente.titulo, TITULO_RECOMPRA)),
    columns: { id: true, estado: true, fechaProgramada: true },
  })
  const dia = (d: Date | null) => (d ? new Date(d.getTime() + OFFSET_ARGENTINA_HORAS * 3600_000).toISOString().slice(0, 10) : '')

  // Repuso después del aviso anterior: esa tarea ya está cumplida.
  for (const p of previas) {
    if (p.estado === 'pendiente' && dia(p.fechaProgramada) < aviso.ultimaCompra) {
      await db.update(actividadesCliente)
        .set({ estado: 'completada', fechaCompletada: new Date(), updatedAt: new Date() })
        .where(eq(actividadesCliente.id, p.id))
      p.estado = 'completada'
    }
  }
  // Una sola tarea abierta, y un aviso por vuelta.
  if (previas.some((p) => p.estado === 'pendiente')) return false
  if (previas.some((p) => dia(p.fechaProgramada) >= aviso.fechaAviso)) return false

  await db.insert(actividadesCliente).values({
    clienteId: f.cliente_id,
    tipo: 'llamada',
    titulo: TITULO_RECOMPRA,
    notas: notaRecompra(aviso),
    estado: 'pendiente',
    fechaProgramada: new Date(),
    asignadoA: f.vendedor_id,
    creadoPor: f.vendedor_id,
  })

  // Push al vendedor: abre la charla con el cliente para escribirle.
  const conv = await db.query.conversations.findFirst({
    where: eq(conversations.clienteId, f.cliente_id),
    columns: { id: true },
  })
  if (conv) {
    await enviarPushAUsuarios([f.vendedor_id], {
      title: `Le toca reponer: ${f.nombre}`,
      body: notaRecompra(aviso).slice(0, 140),
      tag: `recompra-${f.cliente_id}`,
      url: `/crm/clientes/${f.cliente_id}`,
      conversationId: conv.id,
    }).catch((err) => console.error('[recompra] push:', err))
  }
  return true
}

/**
 * Tablero → Ventas: embudo de los leads que entraron en el período, pronóstico
 * de lo que hoy está abierto y por qué se pierden los que se cerraron.
 */
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { leads } from '@/db/schema'
import { ESTADOS_VENTA } from '@/lib/tablero/consultas'
import { montoPropuestaSql } from '@/lib/leads/monto'
import { fuenteLeadSql } from '@/lib/fuentes/informe'
import { labelMotivoPerdida } from '@/lib/leads/motivos-perdida'
import { ARQUETIPOS, type Arquetipo } from '@/lib/leads/arquetipo'
import { calcularPronostico, type FilaPerdida, type FilaPronostico } from './pronostico'

const DIAS_HISTORIA = 180
const lista = (v: readonly string[]) => sql.join(v.map((x) => sql`${x}`), sql`, `)

export type Embudo = {
  entraron: number
  propuesta: number
  muestra: number
  pedido: number
  /** Medianas en días; null si nadie hizo ese recorrido todavía */
  dias: { aPropuesta: number | null; aMuestra: number | null; aPedido: number | null; total: number | null }
}
export type InformeVentas = {
  embudo: Embudo
  pronostico: { filas: FilaPronostico[]; vendidoMes: number }
  perdidas: FilaPerdida[]
}

async function filas<T>(q: SQL): Promise<T[]> {
  return Array.from((await db.execute(q)) as Iterable<unknown>) as T[]
}

const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v))

async function embudo(desde: Date, hasta: Date): Promise<Embudo> {
  const mediana = (a: SQL, b: SQL) =>
    sql`percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ${b} - ${a}) / 86400) FILTER (WHERE ${b} >= ${a})`
  const [f] = await filas<Record<string, unknown>>(sql`
    WITH base AS (
      SELECT l.created_at AS entro,
        (SELECT min(p.created_at) FROM propuestas p
          WHERE p.lead_id = l.id AND p.deleted_at IS NULL AND p.estado NOT IN ('borrador', 'pendiente_aprobacion', 'aprobada')) AS propuesta,
        LEAST(
          (l.muestra_entregada_at AT TIME ZONE 'UTC'),
          (SELECT min(p.created_at) FROM pedidos p
            WHERE p.lead_id = l.id AND p.tipo = 'muestra' AND p.deleted_at IS NULL AND p.estado <> 'cancelado')
        ) AS muestra,
        (SELECT min(p.fecha) FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
          WHERE c.lead_id = l.id AND c.deleted_at IS NULL AND p.tipo = 'venta' AND p.deleted_at IS NULL
            AND p.estado IN (${lista(ESTADOS_VENTA)})) AS pedido
      FROM leads l
      WHERE l.deleted_at IS NULL
        AND l.created_at >= ${desde.toISOString()}::timestamp AND l.created_at < ${hasta.toISOString()}::timestamp
    )
    SELECT count(*)::int AS entraron, count(propuesta)::int AS propuesta, count(muestra)::int AS muestra, count(pedido)::int AS pedido,
      ${mediana(sql`entro`, sql`propuesta`)} AS a_propuesta,
      ${mediana(sql`propuesta`, sql`muestra`)} AS a_muestra,
      ${mediana(sql`COALESCE(muestra, propuesta)`, sql`pedido`)} AS a_pedido,
      ${mediana(sql`entro`, sql`pedido`)} AS total
    FROM base
  `)
  return {
    entraron: Number(f?.['entraron'] ?? 0),
    propuesta: Number(f?.['propuesta'] ?? 0),
    muestra: Number(f?.['muestra'] ?? 0),
    pedido: Number(f?.['pedido'] ?? 0),
    dias: {
      aPropuesta: numero(f?.['a_propuesta']),
      aMuestra: numero(f?.['a_muestra']),
      aPedido: numero(f?.['a_pedido']),
      total: numero(f?.['total']),
    },
  }
}

async function pronostico(inicioMes: Date): Promise<InformeVentas['pronostico']> {
  const cerrado = sql`l.deleted_at IS NULL AND NOT l.is_open
    AND COALESCE(l.won_at, l.perdido_at, l.updated_at) >= now() - make_interval(days => ${DIAS_HISTORIA})`
  const [abiertas, historia, [general], [mes]] = await Promise.all([
    filas<{ etapaId: string; etapa: string; leads: number; monto: number }>(sql`
      SELECT s.id AS "etapaId", s.name AS etapa, count(*)::int AS leads, sum(x.monto)::float8 AS monto
      FROM (SELECT ${leads.stageId} AS stage_id, ${montoPropuestaSql()} AS monto FROM ${leads} WHERE ${leads.isOpen} AND ${leads.deletedAt} IS NULL) x
      JOIN pipeline_stages s ON s.id = x.stage_id
      WHERE x.monto > 0 AND NOT s.is_terminal
      GROUP BY s.id, s.name, s.position ORDER BY s.position
    `),
    // Por qué etapas pasó cada lead cerrado: de dónde salió y adónde fue en cada movimiento
    filas<{ etapaId: string; ganados: number; cerrados: number }>(sql`
      SELECT paso.etapa AS "etapaId", (count(DISTINCT l.id) FILTER (WHERE s.is_won))::int AS ganados, count(DISTINCT l.id)::int AS cerrados
      FROM leads l
      JOIN pipeline_stages s ON s.id = l.stage_id
      JOIN activity_log a ON a.lead_id = l.id AND a.action = 'stage_changed'
      CROSS JOIN LATERAL (VALUES (a.metadata->>'fromStageId'), (a.metadata->>'toStageId')) AS paso(etapa)
      WHERE ${cerrado} AND paso.etapa IS NOT NULL
      GROUP BY paso.etapa
    `),
    filas<{ ganados: number; cerrados: number }>(sql`
      SELECT (count(*) FILTER (WHERE s.is_won))::int AS ganados, count(*)::int AS cerrados
      FROM leads l JOIN pipeline_stages s ON s.id = l.stage_id
      WHERE ${cerrado} AND EXISTS (
        SELECT 1 FROM propuestas p WHERE p.lead_id = l.id AND p.deleted_at IS NULL AND p.estado NOT IN ('borrador', 'pendiente_aprobacion', 'aprobada'))
    `),
    filas<{ total: number }>(sql`
      SELECT COALESCE(sum(total), 0)::float8 AS total FROM pedidos
      WHERE tipo = 'venta' AND deleted_at IS NULL AND estado IN (${lista(ESTADOS_VENTA)}) AND fecha >= ${inicioMes.toISOString()}::timestamp
    `),
  ])
  return { filas: calcularPronostico(abiertas, historia, general ?? { ganados: 0, cerrados: 0 }), vendidoMes: mes?.total ?? 0 }
}

async function perdidas(desde: Date, hasta: Date): Promise<FilaPerdida[]> {
  const datos = await filas<{ motivo: string | null; fuente: string; arquetipo: string | null; grado: string | null; cantidad: number }>(sql`
    SELECT l.motivo_perdida AS motivo, ${fuenteLeadSql()} AS fuente, l.custom_fields->>'arquetipo' AS arquetipo,
      upper(COALESCE(l.bot_grado, l.custom_fields->>'lead_grade')) AS grado, count(*)::int AS cantidad
    FROM leads l JOIN pipeline_stages s ON s.id = l.stage_id
    WHERE l.deleted_at IS NULL AND s.is_terminal AND NOT s.is_won
      AND COALESCE(l.perdido_at, l.updated_at) >= ${desde.toISOString()}::timestamp
      AND COALESCE(l.perdido_at, l.updated_at) < ${hasta.toISOString()}::timestamp
    GROUP BY 1, 2, 3, 4
  `)
  return datos.map((d) => ({
    motivo: labelMotivoPerdida(d.motivo),
    fuente: d.fuente,
    arquetipo: ARQUETIPOS[d.arquetipo as Arquetipo]?.nombre ?? 'Sin definir',
    grado: d.grado ? `Grado ${d.grado}` : 'Sin grado',
    cantidad: d.cantidad,
  }))
}

export async function informeVentas(desde: Date, hasta: Date, inicioMes: Date): Promise<InformeVentas> {
  const [e, p, x] = await Promise.all([embudo(desde, hasta), pronostico(inicioMes), perdidas(desde, hasta)])
  return { embudo: e, pronostico: p, perdidas: x }
}

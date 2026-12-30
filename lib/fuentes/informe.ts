/**
 * Informe por fuente (Análisis → Fuentes de leads): de los leads que entraron
 * en el período, cuántos llegaron a cada paso, estén abiertos o cerrados.
 * Cada lead cuenta en el período en que entró, aunque compre después.
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { CANALES } from '@/lib/leads/canal'
import { ESTADOS_VENTA } from '@/lib/tablero/consultas'

export type FilaFuente = {
  fuente: string
  campania: string | null
  anuncio: string | null
  leads: number
  buenos: number
  reuniones: number
  muestras: number
  compraron: number
  vendido: number
}
export type InformeFuentes = { fuentes: FilaFuente[]; campanias: FilaFuente[] }

type FilaSql = Record<keyof FilaFuente, unknown>

const lista = (valores: readonly string[]) => sql.join(valores.map((v) => sql`${v}`), sql`, `)

export async function informeFuentes(desde: Date, hasta: Date): Promise<InformeFuentes> {
  const filas = await db.execute<FilaSql>(sql`
    WITH base AS (
      SELECT
        CASE
          WHEN l.custom_fields->>'canal_origen' IN (${lista(CANALES)}) THEN l.custom_fields->>'canal_origen'
          WHEN l.source = 'whatsapp' THEN 'WhatsApp sin identificar'
          WHEN l.source = 'manual' THEN 'Cargado a mano'
          ELSE 'Web sin identificar'
        END AS fuente,
        COALESCE(l.custom_fields->>'utm_campaign', '') AS campania,
        COALESCE(l.custom_fields->>'utm_content', l.custom_fields->>'anuncio_titulo', l.custom_fields->>'anuncio_id', '') AS anuncio,
        COALESCE(l.bot_grado, l.custom_fields->>'lead_grade') IN ('A', 'B') AS bueno,
        l.custom_fields->>'reunionAgendadaAt' IS NOT NULL AS reunion,
        l.muestra_entregada_at IS NOT NULL OR EXISTS (
          SELECT 1 FROM pedidos p
          WHERE p.lead_id = l.id AND p.tipo = 'muestra' AND p.deleted_at IS NULL AND p.estado <> 'cancelado'
        ) AS muestra,
        COALESCE(v.pedidos, 0) > 0 AS compro,
        COALESCE(v.total, 0) AS vendido
      FROM leads l
      LEFT JOIN LATERAL (
        SELECT count(*) AS pedidos, sum(p.total) AS total
        FROM pedidos p
        JOIN clientes c ON c.id = p.cliente_id
        WHERE c.lead_id = l.id AND c.deleted_at IS NULL
          AND p.tipo = 'venta' AND p.deleted_at IS NULL AND p.estado IN (${lista(ESTADOS_VENTA)})
      ) v ON true
      WHERE l.deleted_at IS NULL
        AND l.created_at >= ${desde.toISOString()}::timestamptz AND l.created_at < ${hasta.toISOString()}::timestamptz
    )
    SELECT fuente,
      CASE WHEN GROUPING(campania) = 1 THEN NULL ELSE campania END AS campania,
      CASE WHEN GROUPING(anuncio) = 1 THEN NULL ELSE anuncio END AS anuncio,
      count(*)::int AS leads,
      (count(*) FILTER (WHERE bueno))::int AS buenos,
      (count(*) FILTER (WHERE reunion))::int AS reuniones,
      (count(*) FILTER (WHERE muestra))::int AS muestras,
      (count(*) FILTER (WHERE compro))::int AS compraron,
      sum(vendido)::float8 AS vendido
    FROM base
    GROUP BY GROUPING SETS ((fuente), (fuente, campania, anuncio))
    ORDER BY leads DESC, fuente
  `)

  const todas = Array.from(filas as Iterable<FilaSql>).map((f) => ({
    fuente: String(f.fuente),
    campania: f.campania === null ? null : String(f.campania),
    anuncio: f.anuncio === null ? null : String(f.anuncio),
    leads: Number(f.leads),
    buenos: Number(f.buenos),
    reuniones: Number(f.reuniones),
    muestras: Number(f.muestras),
    compraron: Number(f.compraron),
    vendido: Number(f.vendido),
  }))
  return {
    fuentes: todas.filter((f) => f.campania === null),
    campanias: todas.filter((f) => f.campania || f.anuncio).slice(0, 100),
  }
}

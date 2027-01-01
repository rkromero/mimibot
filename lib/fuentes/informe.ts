/**
 * Informe por fuente (Análisis → Fuentes de leads): de los leads que entraron
 * en el período, cuántos llegaron a cada paso, estén abiertos o cerrados.
 * Cada lead cuenta en el período en que entró, aunque compre después.
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { gastoPublicidad } from '@/db/schema'
import { todayStrAR } from '@/lib/dates'
import { gastoDelPeriodo, type GastoMes } from './gasto'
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
  /** Gastado en el período; null si el canal no es pago o no se cargó */
  gasto: number | null
}
export type InformeFuentes = { fuentes: FilaFuente[]; campanias: FilaFuente[]; gastos: GastoMes[] }

type FilaSql = Record<Exclude<keyof FilaFuente, 'gasto'>, unknown>

const lista = (valores: readonly string[]) => sql.join(valores.map((v) => sql`${v}`), sql`, `)

/** De dónde vino el lead `l`, con un nombre para los que no se pudieron identificar. */
export const fuenteLeadSql = () => sql`CASE
  WHEN l.custom_fields->>'canal_origen' IN (${lista(CANALES)}) THEN l.custom_fields->>'canal_origen'
  WHEN l.source = 'whatsapp' THEN 'WhatsApp sin identificar'
  WHEN l.source = 'manual' THEN 'Cargado a mano'
  ELSE 'Web sin identificar'
END`

/** `periodo` son los mismos límites de desde/hasta en días (YYYY-MM-DD, inclusive), para repartir el gasto. */
export async function informeFuentes(desde: Date, hasta: Date, periodo: { desde: string; hasta: string }): Promise<InformeFuentes> {
  const gastos = (await db.select().from(gastoPublicidad)).map((g) => ({ mes: g.mes, canal: g.canal, monto: Number(g.monto) }))
  const gastoCanal = gastoDelPeriodo(gastos, periodo.desde, periodo.hasta, todayStrAR())
  const filas = await db.execute<FilaSql>(sql`
    WITH base AS (
      SELECT
        ${fuenteLeadSql()} AS fuente,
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
    gasto: f.campania === null ? gastoCanal[String(f.fuente)] ?? null : null,
  }))
  const fuentes: FilaFuente[] = todas.filter((f) => f.campania === null)
  // Un canal con gasto y sin ningún lead identificado también se muestra: esa plata salió igual
  for (const [fuente, gasto] of Object.entries(gastoCanal)) {
    if (gasto > 0 && !fuentes.some((f) => f.fuente === fuente)) {
      fuentes.push({ fuente, campania: null, anuncio: null, leads: 0, buenos: 0, reuniones: 0, muestras: 0, compraron: 0, vendido: 0, gasto })
    }
  }
  return {
    fuentes,
    campanias: todas.filter((f) => f.campania || f.anuncio).slice(0, 100),
    gastos,
  }
}

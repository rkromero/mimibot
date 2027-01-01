import { sql, type SQL } from 'drizzle-orm'
import { leads } from '@/db/schema'

/**
 * Plata en juego de un lead: el total (con IVA) de la cantidad que pidió en su
 * última propuesta enviada o aceptada. NULL si todavía no se le mandó ninguna.
 */
export const montoPropuestaSql = (): SQL<number | null> => sql<number | null>`(
  SELECT COALESCE(
    (SELECT (e->>'total')::float8 FROM jsonb_array_elements(p.resultado->'escenarios') e WHERE (e->>'elegido')::boolean LIMIT 1),
    (p.resultado->'escenarios'->0->>'total')::float8
  )
  FROM propuestas p
  WHERE p.lead_id = ${leads.id} AND p.deleted_at IS NULL AND p.estado IN ('enviada', 'aceptada')
  ORDER BY p.updated_at DESC LIMIT 1
)`

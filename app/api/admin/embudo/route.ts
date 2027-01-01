import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { toApiError } from '@/lib/errors'
import { getEmbudo } from '@/lib/admin/embudo.service'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_RANGO_DIAS = 92
const MS_POR_DIA = 24 * 60 * 60 * 1000

function parseOptionalUuid(value: string | null): { value: string | undefined; invalid: boolean } {
  if (value === null) return { value: undefined, invalid: false }
  if (UUID_RE.test(value)) return { value, invalid: false }
  return { value: undefined, invalid: true }
}

/**
 * Parses a YYYY-MM-DD string into a local-midnight Date (consistent with the
 * rest of the admin dashboard). Returns null for malformed or impossible dates.
 */
function parseFecha(value: string | null): Date | null {
  if (value === null || !FECHA_RE.test(value)) return null
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(y, m - 1, d)
  // Reject overflow (e.g. 2026-02-30, month 13) by checking the round-trip.
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
  return date
}

type Rango = { desde: Date; hasta: Date }

function validarRango(d: string | null, h: string | null): Rango | { error: string } {
  const desde = parseFecha(d)
  const hasta = parseFecha(h)
  if (!desde || !hasta) return { error: 'Fechas inválidas (formato esperado YYYY-MM-DD)' }
  if (hasta.getTime() <= desde.getTime()) return { error: 'El rango es inválido: "hasta" debe ser posterior a "desde"' }
  if (Math.round((hasta.getTime() - desde.getTime()) / MS_POR_DIA) > MAX_RANGO_DIAS) {
    return { error: `El rango no puede superar ${MAX_RANGO_DIAS} días` }
  }
  return { desde, hasta }
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    requireAdmin(session.user)

    const { searchParams } = new URL(req.url)

    const rango = validarRango(searchParams.get('desde'), searchParams.get('hasta'))
    // Opcional: el período anterior, para comparar sin hacer otro pedido
    const anterior = searchParams.has('anteriorDesde')
      ? validarRango(searchParams.get('anteriorDesde'), searchParams.get('anteriorHasta'))
      : null
    const invalido = [rango, anterior].find((r) => r && 'error' in r)
    if (invalido && 'error' in invalido) return NextResponse.json({ error: invalido.error }, { status: 400 })

    const territorioResult = parseOptionalUuid(searchParams.get('territorioId'))
    const gerenteResult = parseOptionalUuid(searchParams.get('gerenteId'))
    const vendedorResult = parseOptionalUuid(searchParams.get('vendedorId'))

    if (territorioResult.invalid || gerenteResult.invalid || vendedorResult.invalid) {
      return NextResponse.json({ error: 'Parámetros inválidos' }, { status: 400 })
    }

    const filtros = {
      territorioId: territorioResult.value,
      gerenteId: gerenteResult.value,
      vendedorId: vendedorResult.value,
    }
    const [data, dataAnterior] = await Promise.all([
      getEmbudo({ ...(rango as Rango), ...filtros }),
      anterior ? getEmbudo({ ...(anterior as Rango), ...filtros }) : undefined,
    ])

    return NextResponse.json(dataAnterior ? { data, anterior: dataAnterior } : { data })
  } catch (err) {
    const { message, status } = toApiError(err)
    return NextResponse.json({ error: message }, { status })
  }
}

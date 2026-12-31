import { describe, it, expect } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import { condicionBusquedaCliente, digitosBusqueda, palabrasBusqueda } from '@/lib/clientes/busqueda'
import { esProspectoSql } from '@/lib/clientes/tipo'
import { clienteFiltersSchema } from '@/lib/validations/clientes'

const aSql = (s: NonNullable<ReturnType<typeof condicionBusquedaCliente>>) => new PgDialect().sqlToQuery(s)

describe('búsqueda de clientes', () => {
  it('ignora mayúsculas, acentos y espacios de más', () => {
    expect(palabrasBusqueda('  Panadería   MUÑOZ ')).toEqual(['panaderia', 'munoz'])
  })

  it('reconoce teléfonos y CUIT con separadores, no textos con números', () => {
    expect(digitosBusqueda('+54 9 11 4444-3333')).toBe('5491144443333')
    expect(digitosBusqueda('Ruta 1234')).toBeNull()
    expect(digitosBusqueda('12')).toBeNull()
  })

  it('exige cada palabra, escapa comodines y mira la marca del lead', () => {
    const q = aSql(condicionBusquedaCliente('Ana 100%')!)
    expect(q.params).toEqual(['%ana%', '%100\\%%'])
    expect(q.sql).toContain('l.empresa')
  })

  it('sin texto no filtra', () => {
    expect(condicionBusquedaCliente('   ')).toBeUndefined()
  })
})

describe('tipo de cliente', () => {
  it('un pedido cancelado no convierte en cliente y la muestra no cuenta como venta', () => {
    const { sql } = aSql(esProspectoSql())
    expect(sql).toContain("<> 'cancelado' AND NOT")
    expect(sql).toContain("= 'muestra'")
  })

  it('el filtro acepta solo prospecto o cliente', () => {
    expect(clienteFiltersSchema.safeParse({ tipo: 'prospecto' }).success).toBe(true)
    expect(clienteFiltersSchema.safeParse({ tipo: 'otro' }).success).toBe(false)
  })
})

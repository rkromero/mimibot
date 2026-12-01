import { describe, it, expect } from 'vitest'
import { elegirCliente, resolverItems, terminosCliente } from '@/lib/pedidos/voz/reglas'
import type { Extraccion, ProductoCatalogo } from '@/lib/pedidos/voz/tipos'

const BLANCO_70 = 'aaaaaaaa-0000-4000-8000-000000000001'
const NEGRO_70 = 'aaaaaaaa-0000-4000-8000-000000000002'
const CAJA_24 = 'aaaaaaaa-0000-4000-8000-000000000003'

const catalogo: ProductoCatalogo[] = [
  { id: BLANCO_70, nombre: 'Alfajor CDA Blanco 70GR', marca: 'CDA', pesoG: 70, unidadVenta: 'unidad', precio: 650 },
  { id: NEGRO_70, nombre: 'Alfajor CDA Negro 70GR', marca: 'CDA', pesoG: 70, unidadVenta: 'unidad', precio: 700 },
  { id: CAJA_24, nombre: 'Alfajor Blanco x24 CRISTAL', marca: 'CDA', pesoG: 1440, unidadVenta: 'caja_24', precio: 14000 },
]

function extraccion(items: Extraccion['items'], extra: Partial<Extraccion> = {}): Extraccion {
  return {
    cliente_texto: 'test',
    items,
    descuento_pct: null,
    costo_envio: null,
    observaciones: null,
    dudas: [],
    ...extra,
  }
}

function item(over: Partial<Extraccion['items'][number]>): Extraccion['items'][number] {
  return { texto: 'x', producto_id: null, candidatos_ids: [], cantidad: 1, precio_unitario: null, pregunta: null, ...over }
}

describe('resolverItems', () => {
  it('sin precio dictado usa el de lista', () => {
    const r = resolverItems(extraccion([item({ producto_id: BLANCO_70, cantidad: 200 })]), catalogo)
    expect(r.items[0]).toMatchObject({ productoId: BLANCO_70, cantidad: 200, precioUnitario: 650, precioDictado: false, pregunta: null })
  })

  it('con precio dictado lo respeta', () => {
    const r = resolverItems(extraccion([item({ producto_id: NEGRO_70, cantidad: 20, precio_unitario: 800 })]), catalogo)
    expect(r.items[0]).toMatchObject({ precioUnitario: 800, precioDictado: true })
  })

  it('precio 0 dictado es válido', () => {
    const r = resolverItems(extraccion([item({ producto_id: NEGRO_70, precio_unitario: 0 })]), catalogo)
    expect(r.items[0]).toMatchObject({ precioUnitario: 0, precioDictado: true })
  })

  it('ambiguo: queda pregunta con candidatos del catálogo', () => {
    const r = resolverItems(extraccion([item({
      texto: '200 alfajores 70gr', cantidad: 200, candidatos_ids: [BLANCO_70, NEGRO_70], pregunta: '¿Blanco o negro?',
    })]), catalogo)
    expect(r.items[0]!.productoId).toBeNull()
    expect(r.items[0]!.pregunta).toBe('¿Blanco o negro?')
    expect(r.items[0]!.candidatos.map((c) => c.id)).toEqual([BLANCO_70, NEGRO_70])
  })

  it('un solo candidato válido se elige solo', () => {
    const r = resolverItems(extraccion([item({ candidatos_ids: [NEGRO_70, 'no-existe'] })]), catalogo)
    expect(r.items[0]).toMatchObject({ productoId: NEGRO_70, pregunta: null, candidatos: [] })
  })

  it('id inventado por la IA no pasa', () => {
    const r = resolverItems(extraccion([item({ producto_id: 'bbbbbbbb-0000-4000-8000-000000000009' })]), catalogo)
    expect(r.items[0]!.productoId).toBeNull()
    expect(r.items[0]!.pregunta).toMatch(/No encontré/)
  })

  it('cantidad inválida pide la cantidad', () => {
    const r = resolverItems(extraccion([item({ producto_id: BLANCO_70, cantidad: 0 })]), catalogo)
    expect(r.items[0]!.pregunta).toBe('¿Qué cantidad?')
  })

  it('descuento y envío: se acotan y null es 0', () => {
    expect(resolverItems(extraccion([], { descuento_pct: 150, costo_envio: -5 }), catalogo))
      .toMatchObject({ descuento: 100, costoEnvio: 0 })
    expect(resolverItems(extraccion([], { descuento_pct: 10, costo_envio: 3500 }), catalogo))
      .toMatchObject({ descuento: 10, costoEnvio: 3500 })
    expect(resolverItems(extraccion([]), catalogo)).toMatchObject({ descuento: 0, costoEnvio: 0 })
  })
})

describe('clientes', () => {
  it('terminosCliente saca relleno y acentos', () => {
    expect(terminosCliente('al cliente José Pérez')).toEqual(['jose', 'perez'])
  })

  it('un solo resultado se elige', () => {
    expect(elegirCliente('test', [{ id: '1', nombre: 'Test SA' }]).cliente?.id).toBe('1')
  })

  it('varios: elige el que coincide exacto, si no quedan como candidatos', () => {
    const res = [{ id: '1', nombre: 'Test' }, { id: '2', nombre: 'Test Dos' }]
    expect(elegirCliente('el cliente test', res).cliente?.id).toBe('1')
    const otro = elegirCliente('perez', [{ id: '1', nombre: 'Juan Perez' }, { id: '2', nombre: 'Ana Perez' }])
    expect(otro.cliente).toBeNull()
    expect(otro.candidatos).toHaveLength(2)
  })
})

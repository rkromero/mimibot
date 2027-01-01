import { expect, it } from 'vitest'
import { hrefActivo, menuDelRol } from '@/components/shared/menu'
import { ordenarEsperas } from '@/lib/hoy/tipos'

it('primero los que se pueden contestar libremente, el más viejo arriba', () => {
  const ahora = new Date('2027-01-10T12:00:00Z')
  const e = (id: string, horas: number) => ({ id, desde: new Date(ahora.getTime() - horas * 3_600_000).toISOString() })
  expect(ordenarEsperas([e('1h', 1), e('3d', 72), e('20h', 20), e('2d', 48)], ahora).map((x) => x.id)).toEqual(['20h', '1h', '2d', '3d'])
})

it('marca un solo ítem del menú, también en las pestañas del Tablero', () => {
  const admin = menuDelRol('admin')
  expect(hrefActivo(admin, '/admin/fuentes')).toBe('/admin/tablero')
  expect(hrefActivo(admin, '/crm/clientes/123')).toBe('/crm/clientes')
  expect(hrefActivo(admin, '/otra')).toBeNull()
})

it('cada rol ve lo suyo', () => {
  const hrefs = (r: Parameters<typeof menuDelRol>[0]) => menuDelRol(r).flatMap((g) => g.items.map((i) => i.href))
  expect(hrefs('agent')).not.toContain('/admin/gastos')
  expect(hrefs('agent')).toContain('/hoy')
  expect(hrefs('fabrica')).not.toContain('/pipeline')
})

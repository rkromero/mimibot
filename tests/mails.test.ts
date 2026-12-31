import { createHmac } from 'crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/db', () => ({ db: {} }))

import { contenidoSchema, mailSchema, MAIL_VACIO } from '@/lib/mails/contenido'
import { motivoSalida } from '@/lib/mails/inscripciones'
import { emailValido, enVentana, proximoPaso } from '@/lib/mails/reglas'
import { armarMail, personalizar, primerNombre } from '@/lib/mails/render'
import { firmaValida } from '@/lib/mails/seguimiento'
import datos from '@/lib/mails/semilla.json'

const dia = (n: number) => new Date(Date.UTC(2027, 0, 1 + n, 15))
const pasos = [{ mailId: 'c', dia: 5 }, { mailId: 'a', dia: 0 }, { mailId: 'b', dia: 2 }]

describe('proximoPaso', () => {
  it('arranca por el primer día', () => {
    expect(proximoPaso(pasos, { inicioAt: dia(0), ultimoDia: null, ultimoEnvioAt: null }, new Set())).toMatchObject({ mailId: 'a', desde: dia(0) })
  })
  it('cuenta desde el último que salió, así una pausa no junta varios', () => {
    expect(proximoPaso(pasos, { inicioAt: dia(0), ultimoDia: 0, ultimoEnvioAt: dia(20) }, new Set(['a']))).toMatchObject({ mailId: 'b', desde: dia(22) })
  })
  it('no vuelve a días anteriores ni repite, y termina', () => {
    const conViejo = [...pasos, { mailId: 'z', dia: 1 }]
    expect(proximoPaso(conViejo, { inicioAt: dia(0), ultimoDia: 2, ultimoEnvioAt: dia(2) }, new Set(['a', 'b']))?.mailId).toBe('c')
    expect(proximoPaso(pasos, { inicioAt: dia(0), ultimoDia: 5, ultimoEnvioAt: dia(5) }, new Set(['a', 'b', 'c']))).toBeNull()
  })
})

describe('enVentana', () => {
  const v = { horaDesde: 9, horaHasta: 20, finDeSemana: false }
  it('usa la hora argentina', () => {
    expect(enVentana(new Date('2027-01-04T12:30:00Z'), v)).toBe(true) // lunes 9:30
    expect(enVentana(new Date('2027-01-04T11:30:00Z'), v)).toBe(false) // 8:30
  })
  it('respeta el fin de semana', () => {
    const sabado = new Date('2027-01-02T15:00:00Z')
    expect(enVentana(sabado, v)).toBe(false)
    expect(enVentana(sabado, { ...v, finDeSemana: true })).toBe(true)
  })
})

describe('motivoSalida', () => {
  const cadena = { disparador: 'propuesta', arquetipos: ['mostrador'] }
  const lead = { isOpen: true, wonAt: null, deletedAt: null, customFields: { arquetipo: 'mostrador' } }
  const o = { email: 'a@b.com', baja: false, manual: false }
  it('sigue si nada cambió', () => expect(motivoSalida(cadena, lead, o)).toBeNull())
  it('sale por compra, pérdida, baja y arquetipo', () => {
    expect(motivoSalida(cadena, { ...lead, wonAt: new Date() }, o)).toBe('Compró')
    expect(motivoSalida(cadena, { ...lead, isOpen: false }, o)).toBe('Lead cerrado')
    expect(motivoSalida(cadena, lead, { ...o, baja: true })).toBe('No recibe más mails')
    expect(motivoSalida(cadena, { ...lead, customFields: { arquetipo: 'distribuidor' } }, o)).toBe('Cambió el arquetipo')
  })
  it('puesto a mano no sale por el arquetipo', () => {
    expect(motivoSalida(cadena, { ...lead, customFields: { arquetipo: 'distribuidor' } }, { ...o, manual: true })).toBeNull()
  })
  it('la de después de la compra sigue aunque esté ganado', () => {
    expect(motivoSalida({ disparador: 'compra', arquetipos: [] }, { ...lead, wonAt: new Date(), isOpen: false }, o)).toBeNull()
  })
})

describe('armado del mail', () => {
  const datosLead = { baseUrl: 'https://crm.test', nombre: 'MARÍA laura', empresa: null, urlBaja: 'https://crm.test/baja' }
  it('personaliza y limpia lo que falta', () => {
    expect(primerNombre('MARÍA laura')).toBe('María')
    expect(primerNombre('+54 9 11')).toBe('')
    expect(personalizar('Hola, [nombre]:', { nombre: null })).toBe('Hola:')
    expect(personalizar('Para [empresa]', { nombre: null, empresa: 'Sur' })).toBe('Para Sur')
  })
  it('no deja pasar HTML de los datos ni del texto', () => {
    const m = armarMail({ ...MAIL_VACIO, contenido: { ...MAIL_VACIO.contenido, titulo: '<script>x</script> [empresa]' } }, { ...datosLead, empresa: '<b>' })
    expect(m.html).not.toContain('<script>')
    expect(m.html).toContain('&lt;b&gt;')
  })
  it('numera los enlaces, menos el de baja', () => {
    const m = armarMail(MAIL_VACIO, { ...datosLead, enlace: (_, n) => `https://crm.test/c/${n}` })
    expect(m.enlaces).toHaveLength(4)
    expect(m.enlaces[1]).toMatch(/^https:\/\/wa\.me\/\d+\?text=/)
    expect(m.html).toContain('href="https://crm.test/c/3"')
    expect(m.html).toContain('href="https://crm.test/baja"')
  })
  it('los 90 mails cargados son válidos y las cadenas los encuentran', () => {
    expect(datos.mails).toHaveLength(90)
    for (const m of datos.mails) expect(armarMail(mailSchema.parse(m), datosLead).html).not.toMatch(/\[(nombre|empresa)\]/)
    const claves = new Set(datos.mails.map((m) => m.clave))
    for (const c of datos.cadenas) {
      expect(new Set(c.pasos.map((p) => p.dia)).size).toBe(c.pasos.length)
      for (const p of c.pasos) expect(claves.has(p.mail)).toBe(true)
    }
  })
  it('solo acepta imágenes propias', () => {
    const portada = { src: 'https://otro.com/x.png', alt: '' }
    expect(contenidoSchema.safeParse({ ...MAIL_VACIO.contenido, titulo: 'x', portada }).success).toBe(false)
  })
})

describe('firmaValida', () => {
  const secreto = `whsec_${Buffer.from('clave').toString('base64')}`
  const t = 1_800_000_000
  const firma = `v1,${createHmac('sha256', 'clave').update(`msg.${t}.{}`).digest('base64')}`
  it('acepta la correcta y rechaza cambios o avisos viejos', () => {
    const h = { id: 'msg', timestamp: String(t), firma }
    expect(firmaValida(secreto, h, '{}', t * 1000)).toBe(true)
    expect(firmaValida(secreto, h, '{"a":1}', t * 1000)).toBe(false)
    expect(firmaValida(secreto, h, '{}', (t + 600) * 1000)).toBe(false)
    expect(firmaValida(secreto, { ...h, firma: null }, '{}', t * 1000)).toBe(false)
  })
})

it('emailValido', () => {
  expect(emailValido('a.b@c.com.ar')).toBe(true)
  expect(emailValido('a@b')).toBe(false)
  expect(emailValido('a@b.com,c@d.com')).toBe(false)
})

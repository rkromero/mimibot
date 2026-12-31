import { createHmac } from 'crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/db', () => ({ db: {} }))

import { contenidoSchema, htmlDe, mailSchema } from '@/lib/mails/contenido'
import { motivoSalida } from '@/lib/mails/inscripciones'
import { avanceAlCambiar, CAMBIO_ARQUETIPO, emailValido, enVentana, modoEntrada, proximoPaso } from '@/lib/mails/reglas'
import { alFinal, armarMail, avisosHtml, personalizar, primerNombre } from '@/lib/mails/render'
import { filtrosDe, numerosDe, pasaFiltro } from '@/lib/mails/resumen'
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

describe('modoEntrada', () => {
  const cad = (id: string, arq: string, disparador = 'propuesta') => ({ id, disparador, arquetipos: [arq] })
  const [a, b] = [cad('A', 'mostrador'), cad('B', 'distribuidor')]
  const previa = (cadena: typeof a, estado: string, motivo: string | null = null) => ({ cadena, estado, motivo })
  it('entra de nuevo, por cambio o retoma', () => {
    expect(modoEntrada(a, [], 'mostrador')).toBe('nueva')
    expect(modoEntrada(b, [previa(a, 'detenida', CAMBIO_ARQUETIPO)], 'distribuidor')).toBe('cambio')
    expect(modoEntrada(b, [previa(a, 'terminada')], 'distribuidor')).toBe('cambio')
    expect(modoEntrada(a, [previa(a, 'detenida', CAMBIO_ARQUETIPO), previa(b, 'detenida', CAMBIO_ARQUETIPO)], 'mostrador')).toBe('retomar')
  })
  it('retoma si se había cortado por perdido y ahora corresponde', () => {
    expect(modoEntrada(a, [previa(a, 'detenida', 'Lead cerrado')], 'mostrador')).toBe('retomar')
    expect(modoEntrada(b, [previa(a, 'detenida', 'Lead cerrado')], 'distribuidor')).toBe('cambio')
  })
  it('no entra si está en una, si terminó la suya o si salió por otra cosa', () => {
    expect(modoEntrada(b, [previa(a, 'activa')], 'distribuidor')).toBeNull()
    expect(modoEntrada(a, [previa(a, 'terminada')], 'mostrador')).toBeNull()
    expect(modoEntrada(cad('C', 'mostrador'), [previa(a, 'terminada')], 'mostrador')).toBeNull()
    expect(modoEntrada(b, [previa(a, 'detenida', 'Lo sacaron a mano')], 'distribuidor')).toBeNull()
    expect(modoEntrada(cad('D', 'x', 'compra'), [previa(a, 'detenida', 'Compró')], 'x')).toBe('nueva')
  })
})

describe('avanceAlCambiar', () => {
  const nada = new Set<string>()
  const sigue = (previo: Parameters<typeof avanceAlCambiar>[1], o: { propuesta: number; ultimo: number | null; hoy: number }) =>
    proximoPaso(pasos, avanceAlCambiar(pasos, previo, { propuestaAt: dia(o.propuesta), ultimoMailAt: o.ultimo === null ? null : dia(o.ultimo), ahora: dia(o.hoy) }), nada)
  it('con la propuesta del día manda la bienvenida', () => {
    expect(sigue(null, { propuesta: 0, ultimo: 0, hoy: 1 })).toMatchObject({ mailId: 'a', desde: dia(1) })
  })
  it('después la saltea, y deja un día desde el último mail', () => {
    expect(sigue(null, { propuesta: 0, ultimo: 4, hoy: 10 })).toMatchObject({ mailId: 'b', desde: dia(5) })
    expect(sigue(null, { propuesta: 0, ultimo: 10, hoy: 10 })).toMatchObject({ mailId: 'b', desde: dia(11) })
    expect(sigue(null, { propuesta: 0, ultimo: null, hoy: 10 })).toMatchObject({ mailId: 'b', desde: dia(10) })
  })
  it('al volver sigue donde quedó, sin juntar mails', () => {
    const previo = { inicioAt: dia(0), ultimoDia: 2, ultimoEnvioAt: dia(2) }
    const conRecibidos = (ultimo: number, hoy: number) =>
      proximoPaso(pasos, avanceAlCambiar(pasos, previo, { propuestaAt: dia(0), ultimoMailAt: dia(ultimo), ahora: dia(hoy) }), new Set(['a', 'b']))
    expect(conRecibidos(20, 20)).toMatchObject({ mailId: 'c', desde: dia(21) })
    expect(conRecibidos(3, 3)).toMatchObject({ mailId: 'c', desde: dia(5) })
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
  const lead = { isOpen: true, wonAt: null, deletedAt: null, motivoPerdida: null as string | null, customFields: { arquetipo: 'mostrador' } }
  const o = { email: 'a@b.com', baja: false, manual: false }
  it('sigue si nada cambió', () => expect(motivoSalida(cadena, lead, o)).toBeNull())
  it('sale por compra, pérdida, baja y arquetipo', () => {
    expect(motivoSalida(cadena, { ...lead, wonAt: new Date() }, o)).toBe('Compró')
    expect(motivoSalida(cadena, { ...lead, isOpen: false }, o)).toBe('Lead cerrado')
    expect(motivoSalida(cadena, lead, { ...o, baja: true })).toBe('No recibe más mails')
    expect(motivoSalida(cadena, { ...lead, customFields: { arquetipo: 'distribuidor' } }, o)).toBe('Cambió el arquetipo')
  })
  it('perdido: sigue o se corta según el motivo', () => {
    const perdido = (motivoPerdida: string | null) => motivoSalida(cadena, { ...lead, isOpen: false, motivoPerdida }, o)
    for (const m of ['no_era_el_momento', 'no_califica', 'sin_respuesta']) expect(perdido(m)).toBeNull()
    for (const m of ['precio', 'minimos', 'inversion_packaging', 'otro_proveedor', 'otro', null]) expect(perdido(m)).toBe('Lead cerrado')
  })
  it('perdido que sigue: igual sale por baja, por compra y si compró con otro lead', () => {
    const l = { ...lead, isOpen: false, motivoPerdida: 'no_era_el_momento' }
    expect(motivoSalida(cadena, l, { ...o, baja: true })).toBe('No recibe más mails')
    expect(motivoSalida(cadena, { ...l, wonAt: new Date() }, o)).toBe('Compró')
    expect(motivoSalida(cadena, l, { ...o, comproDespues: true })).toBe('Compró')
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
  const armar = (html: string, d = {}) => armarMail({ asunto: 'Hola [nombre]', previo: 'Para [empresa]', html }, { ...datosLead, empresa: 'Sur', ...d })
  const conClic = { enlace: (_: string, n: number) => `https://crm.test/c/${n}` }

  it('los datos del lead no pueden meter HTML', () => {
    const m = armar('<body><p title="[empresa]">[empresa]</p></body>', { empresa: '"><script>$&' })
    expect(m.html).not.toContain('<script>')
    expect(m.html).toContain('>&quot;&gt;&lt;script&gt;$&amp;</p>')
  })
  it('sigue los enlaces web y deja quietos la baja, mailto y anclas', () => {
    const m = armar(`<body><a class=x href='https://a.com/?x=1&amp;y=[nombre] [empresa]'>A</a><A HREF=http://b.com>B</A><a href="mailto:a@b.com">C</a><a href="#x">D</a><a href="[link_baja]">E</a></body>`, { ...conClic, empresa: 'Dulce & Sur' })
    expect(m.enlaces).toEqual(['https://a.com/?x=1&y=Mar%C3%ADa Dulce%20%26%20Sur', 'http://b.com'])
    expect(m.html).toContain('href="https://crm.test/c/0"')
    expect(m.html).toContain('HREF="https://crm.test/c/1"')
    for (const u of ['mailto:a@b.com', '#x', 'https://crm.test/baja']) expect(m.html).toContain(`href="${u}"`)
  })
  it('entiende el enlace de baja como lo dejan otros editores, y si falta lo agrega una sola vez', () => {
    for (const u of ['http://[link_baja]', '%5Blink_baja%5D']) {
      expect(armar(`<body><a href="${u}">x</a></body>`).html.match(/href="https:\/\/crm\.test\/baja"/g)).toHaveLength(1)
    }
    expect(armar('<body><p>x</p></body>').html).toMatch(/href="https:\/\/crm\.test\/baja"[^>]*>darte de baja<\/a>\.<\/p><\/body>/)
  })
  it('acepta un pedazo de código sin página y completa las imágenes propias', () => {
    const m = armar('<p>Hola, [nombre]:</p><img src="/mails/x.png"><img src="//cdn.com/y.png"><td style="background:url(/mails/z.png)">')
    expect(m.html).toMatch(/^<!DOCTYPE html>/)
    expect(m.html).toContain('Hola, María:')
    expect(m.html).toContain('src="https://crm.test/mails/x.png"')
    expect(m.html).toContain('src="//cdn.com/y.png"')
    expect(m.html).toContain('url(https://crm.test/mails/z.png)')
    expect(m.html).toMatch(/<body[^>]*>\s*<div style="display:none[^>]*>Para Sur<\/div>/)
    expect(alFinal('<html><body>x</html>', '!')).toBe('<html><body>x!</body></html>')
  })
  it('arma la versión sin formato', () => {
    const { texto } = armar('<html><head><style>p{}</style></head><body><h1>T&iacute;tulo</h1><p>Uno<br>dos</p><ul><li>Punto</li></ul><a href="https://a.com">Ver</a></body></html>')
    expect(texto).toMatch(/^Título\n\nUno\ndos\n\n- Punto\n\nVer \(https:\/\/a\.com\)/)
    expect(texto).toContain('darte de baja (https://crm.test/baja)')
  })
  it('avisa lo que no va a andar', () => {
    expect(avisosHtml('<a href="[link_baja]">x</a><img src="https://a.com/x.png">')).toEqual([])
    expect(avisosHtml('<img src="images/foto.png"><img src="data:image/png;base64,x"><script></script>')).toHaveLength(4)
  })
  it('los 90 mails cargados son válidos y las cadenas los encuentran', () => {
    expect(datos.mails).toHaveLength(90)
    for (const m of datos.mails) {
      const html = htmlDe(m.contenido)
      expect(avisosHtml(html)).toEqual([])
      const r = armarMail(mailSchema.parse({ ...m, html }), datosLead)
      expect(r.html).not.toMatch(/\[(nombre|empresa|link_baja)\]/)
      expect(r.html.match(/href="https:\/\/crm\.test\/baja"/g)).toHaveLength(1)
      expect(r.enlaces.length).toBeGreaterThanOrEqual(3)
    }
    const claves = new Set(datos.mails.map((m) => m.clave))
    for (const c of datos.cadenas) {
      expect(new Set(c.pasos.map((p) => p.dia)).size).toBe(c.pasos.length)
      for (const p of c.pasos) expect(claves.has(p.mail)).toBe(true)
    }
  })
  it('solo acepta imágenes propias', () => {
    const portada = { src: 'https://otro.com/x.png', alt: '' }
    expect(contenidoSchema.safeParse({ ...datos.mails[0]!.contenido, portada }).success).toBe(false)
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

describe('resumen de los mails de una persona', () => {
  const e = (estado: string, abierto = false, clic = false) => ({ estado, abiertoAt: abierto ? '2026-12-30' : null, clicAt: clic ? '2026-12-30' : null })
  const envios = [e('entregado', true, true), e('entregado', true), e('enviado'), e('entregado'), e('entregado', false, true)]

  it('cuenta los que salieron, los abiertos y los que tuvieron clic', () => {
    expect(numerosDe([...envios, e('pendiente'), e('rebotado'), e('omitido')])).toEqual({ enviados: 5, abiertos: 3, clics: 2 })
  })

  it('un clic cuenta como abierto aunque no se haya registrado la apertura', () => {
    expect(pasaFiltro(e('entregado', false, true), 'abiertos')).toBe(true)
    expect(pasaFiltro(e('entregado', false, true), 'sin_abrir')).toBe(false)
  })

  it('"Por salir" y "Con problemas" solo aparecen si hay alguno', () => {
    expect(filtrosDe(envios).map((f) => `${f.id} ${f.n}`)).toEqual(['todos 5', 'abiertos 3', 'sin_abrir 2', 'clic 2'])
    expect(filtrosDe([...envios, e('pendiente'), e('rebotado')]).map((f) => f.id)).toContain('por_salir')
    expect(filtrosDe([...envios, e('fallido')]).at(-1)).toMatchObject({ id: 'problema', n: 1 })
  })
})

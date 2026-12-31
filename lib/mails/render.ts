/**
 * Arma el HTML del mail a partir de sus bloques. Tablas y estilos en línea
 * porque es lo que entienden los programas de correo.
 */
import type { Bloque, ContenidoMail } from './contenido'

const ROJO = '#C8102E', CARBON = '#2B2E33', GRIS = '#6A7076', CLARO = '#F2F2F0', LINEA = '#D5D6D4', BLANCO = '#FFFFFF'
const F = 'Inter,Arial,Helvetica,sans-serif', T = 'Montserrat,Arial,Helvetica,sans-serif'
const TB = 'role="presentation" cellpadding="0" cellspacing="0" border="0"'
const FONDO = { rojo: ROJO, carbon: CARBON, claro: CLARO, blanco: BLANCO }
export const WHATSAPP_ALIPRO = '5491178243412'

const MARCAS = [
  ['duo', 'düo'], ['mimi', 'mimi'], ['laperla', 'La Perla'],
  ['signodeoro', 'Signo de Oro'], ['jetaime', "Je t'aime Alfajores"], ['sanjose', 'San Jose Pionono y Bizcochuelo'],
] as const

export type DatosRender = {
  /** Sin barra final. Vacío = rutas relativas (vista previa dentro del CRM) */
  baseUrl: string
  nombre: string | null
  empresa?: string | null
  urlBaja: string
  /** Envuelve cada enlace para saber si lo tocaron; recibe el destino y su número */
  enlace?: (destino: string, n: number) => string
}

export type MailArmado = { asunto: string; html: string; texto: string; enlaces: string[] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** "MARÍA laura pérez" → "María". Vacío si no parece un nombre. */
export function primerNombre(nombre: string | null): string {
  const p = nombre?.trim().split(/\s+/)[0] ?? ''
  if (!/^\p{L}[\p{L}'’-]+$/u.test(p)) return ''
  return p.charAt(0).toLocaleUpperCase('es') + p.slice(1).toLocaleLowerCase('es')
}

/** Reemplaza [nombre] y [empresa]. Sin dato, saca también la coma que quedaría colgando. */
export function personalizar(s: string, d: { nombre: string | null; empresa?: string | null }): string {
  const poner = (t: string, campo: string, valor: string) =>
    valor
      ? t.replaceAll(`[${campo}]`, valor)
      : t.replace(new RegExp(`,?[ \\t]*\\[${campo}\\]`, 'g'), '')
  return poner(poner(s, 'nombre', primerNombre(d.nombre)), 'empresa', d.empresa?.trim() ?? '')
}

export function armarMail(mail: { asunto: string; previo: string; contenido: ContenidoMail }, d: DatosRender): MailArmado {
  const m = mail.contenido
  const enlaces: string[] = []
  const txt = (s: string) => esc(personalizar(s, d))
  const link = (destino: string) => {
    const n = enlaces.push(destino) - 1
    return esc(d.enlace ? d.enlace(destino, n) : destino)
  }
  const url = (ruta: string) => d.baseUrl + ruta
  const fila = (x: string, pad = '0 40px 28px', bg = BLANCO) =>
    `<tr><td class="px" bgcolor="${bg}" style="background-color:${bg};padding:${pad};">${x}</td></tr>\n`
  const p = (s: string, c = CARBON, z = 16, mb = 0) =>
    `<p style="margin:0 0 ${mb}px;font-family:${F};font-size:${z}px;line-height:1.6;color:${c};">${txt(s).replace(/\n/g, '<br>')}</p>`
  const h2 = (s: string, c = CARBON, mb = 14) =>
    s ? `<h2 style="margin:0 0 ${mb}px;font-family:${T};font-size:21px;line-height:1.3;font-weight:700;color:${c};">${txt(s)}</h2>` : ''
  const img = (src: string, alt: string, w: number) =>
    `<img src="${esc(url(src))}" width="${w}" alt="${esc(alt)}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;font-family:${F};font-size:15px;line-height:1.5;color:${CARBON};">`
  const recuadro = (titulo: string, cuerpo: string, o: { bg: string; titulo: string; texto: string; aire: string; estilo: string; abajo: number }, pad: string) =>
    fila(`<table ${TB} width="100%"><tr><td bgcolor="${o.bg}" style="background-color:${o.bg};padding:${o.aire};"><p style="margin:0 0 ${o.abajo}px;font-family:${T};font-size:15px;line-height:1.3;font-weight:700;color:${o.titulo};">${titulo}</p><p style="margin:0;font-family:${F};font-size:18px;${o.estilo}color:${o.texto};">${txt(cuerpo).replace(/\n/g, '<br>')}</p></td></tr></table>`, pad)

  const bloque = (b: Bloque): string => {
    switch (b.tipo) {
      case 'parrafo': return fila(p(b.texto), '0 40px 18px')
      case 'nota': return fila(p(b.texto, GRIS, 14), '0 40px 28px')
      case 'imagen': return fila(img(b.src, b.alt, 560), '10px 40px 32px')
      case 'resumen': return recuadro('En resumen', b.texto, { bg: CLARO, titulo: ROJO, texto: CARBON, aire: '22px 26px', estilo: 'line-height:1.5;font-weight:600;', abajo: 6 }, '8px 40px 32px')
      case 'cita': return recuadro('Para copiar y adaptar', b.texto, { bg: CARBON, titulo: BLANCO, texto: BLANCO, aire: '26px 28px', estilo: 'line-height:1.55;', abajo: 8 }, '4px 40px 32px')
      case 'puntos': {
        const filas = b.items.map((it, i) => {
          const abajo = i === b.items.length - 1 ? 0 : 26
          return `<tr><td width="64" valign="top" style="padding:0 18px ${abajo}px 0;"><img src="${esc(url(`/mails/icono_${it.icono}.png`))}" width="60" height="60" alt="" style="display:block;border:0;width:60px;height:60px;"></td><td valign="top" style="padding:0 0 ${abajo}px;"><h3 style="margin:0 0 6px;font-family:${T};font-size:18px;line-height:1.35;font-weight:700;color:${CARBON};">${txt(it.titulo)}</h3>${p(it.texto)}</td></tr>`
        }).join('')
        return fila(`<table ${TB} width="100%">${filas}</table>`, '4px 40px 34px')
      }
      case 'tabla': {
        const n = b.filas[0]?.length ?? 2
        const z = n === 2 ? 15 : 14
        const filas = b.filas.map((f, i) => `<tr>${f.map((c, j) => i === 0
          ? `<th align="left" valign="bottom" style="padding:11px 10px;background-color:${CARBON};font-family:${F};font-size:${z}px;line-height:1.35;font-weight:600;color:${BLANCO};">${txt(c)}</th>`
          : `<td valign="top" width="${Math.floor(100 / n)}%" style="padding:12px 10px;border-bottom:1px solid ${LINEA};font-family:${F};font-size:${z}px;line-height:1.45;font-weight:${j === 0 ? 600 : 400};color:${CARBON};">${txt(c)}</td>`).join('')}</tr>`).join('')
        return fila(`${h2(b.titulo)}<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">${filas}</table>`, '4px 40px 28px')
      }
      case 'lista': {
        const filas = b.items.map((c) => `<tr><td width="24" valign="top" style="padding:3px 14px 14px 0;"><table ${TB}><tr><td width="18" height="18" style="width:18px;height:18px;border:2px solid ${ROJO};font-size:1px;line-height:1px;">&nbsp;</td></tr></table></td><td valign="top" style="padding:0 0 14px;">${p(c)}</td></tr>`).join('')
        return fila(`${h2(b.titulo)}<table ${TB} width="100%">${filas}</table>`, '4px 40px 18px')
      }
    }
  }

  const bg = FONDO[m.fondo]
  const oscuro = m.fondo === 'rojo' || m.fondo === 'carbon'
  const franja = m.fondo === 'rojo' ? CARBON : ROJO
  const asunto = personalizar(mail.asunto, d)
  const previo = personalizar(mail.previo, d)

  let o = fila(`<table ${TB} width="100%"><tr><td valign="middle"><a href="${link('https://alipro.com.ar')}" style="text-decoration:none;"><img src="${esc(url('/mails/logo_rojo.png'))}" width="140" alt="ALIPRO" style="display:block;border:0;width:140px;height:auto;font-family:${T};font-size:22px;font-weight:700;color:${ROJO};"></a></td><td align="right" valign="middle" style="font-family:${F};font-size:13px;line-height:1.4;color:${GRIS};">${txt(m.etiqueta)}<br>${txt(m.detalle)}</td></tr></table>`, '22px 40px')
  o += fila(`<h1 class="h1" style="margin:0;font-family:${T};font-size:36px;line-height:1.18;font-weight:700;color:${oscuro ? BLANCO : CARBON};">${txt(m.titulo)}</h1>`, m.portada ? '40px 40px 22px' : '40px', bg)
  if (m.portada) o += `<tr><td bgcolor="${bg}" style="background-color:${bg};padding:0;">${img(m.portada.src, m.portada.alt, 640)}</td></tr>\n`
  o += fila(p('Hola, [nombre]:'), m.fondo === 'blanco' ? '20px 40px 14px' : '36px 40px 14px')
  o += m.bloques.map(bloque).join('')
  if (m.boton) {
    const wa = `https://wa.me/${WHATSAPP_ALIPRO}${m.whatsapp ? `?text=${encodeURIComponent(personalizar(m.whatsapp, d))}` : ''}`
    o += fila(`${h2('El próximo paso', BLANCO, 8)}${p(m.proximo, BLANCO, 16, 22)}<table ${TB}><tr><td bgcolor="${BLANCO}" style="background-color:${BLANCO};"><a href="${link(wa)}" style="display:inline-block;padding:15px 28px;font-family:${T};font-size:16px;line-height:1.2;font-weight:700;color:${franja};text-decoration:none;">${txt(m.boton)}</a></td></tr></table>`, '34px 40px 38px', franja)
  }
  o += fila(`${p('Saludos,', CARBON, 16, 12)}<p style="margin:0;font-family:${F};font-size:16px;line-height:1.55;color:${CARBON};"><strong style="font-weight:600;">Rodolfo Romero</strong><br>Presidente de ALIPRO<br><a href="${link(`https://wa.me/${WHATSAPP_ALIPRO}`)}" style="color:${CARBON};">WhatsApp</a> &nbsp;·&nbsp; <a href="${link('https://alipro.com.ar')}" style="color:${CARBON};">alipro.com.ar</a></p>`, '34px 40px 36px')

  const logo = ([a, n]: readonly [string, string], k: number) =>
    `<td width="33%" style="padding:0 ${[8, 4, 0][k]}px 8px ${[0, 4, 8][k]}px;"><img src="${esc(url(`/mails/marca_${a}.png`))}" width="184" alt="${esc(n)}" style="display:block;width:100%;height:auto;border:0;font-family:${F};font-size:14px;color:${CARBON};"></td>`
  const logos = `<tr>${MARCAS.slice(0, 3).map(logo).join('')}</tr><tr>${MARCAS.slice(3).map(logo).join('')}</tr>`
  o += fila(`<p style="margin:0 0 12px;font-family:${T};font-size:15px;line-height:1.3;font-weight:700;color:${CARBON};">Marcas que fabrican con nosotros</p><table ${TB} width="100%">${logos}</table><p style="margin:14px 0 4px;font-family:${F};font-size:15px;line-height:1.5;color:${CARBON};">“El mejor servicio de producción para terceros que encontramos: seriedad y cumplimiento total en fason de alfajores.”</p><p style="margin:0 0 20px;font-family:${F};font-size:13px;line-height:1.5;color:${GRIS};">Dulce Sur, reseña de Google</p><p style="margin:0 0 8px;font-family:${F};font-size:13px;line-height:1.5;color:${CARBON};">Planta con RNE · Buenas Prácticas de Manufactura · Trazabilidad por lote</p><p style="margin:0;font-family:${F};font-size:13px;line-height:1.5;color:${GRIS};">${txt(m.motivo)} <a href="${esc(d.urlBaja)}" style="color:${GRIS};">Darme de baja</a></p>`, '30px 40px 34px', CLARO)

  const html = `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(asunto)}</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Montserrat:wght@700&display=swap');
body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
table{border-spacing:0;}
@media only screen and (max-width:600px){
.wrap{width:100%!important;}
.px{padding-left:22px!important;padding-right:22px!important;}
.h1{font-size:29px!important;}
}
</style>
</head>
<body style="margin:0;padding:0;background-color:#E4E5E3;">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#E4E5E3;">${esc(previo)}</div>
<table ${TB} width="100%" bgcolor="#E4E5E3" style="background-color:#E4E5E3;"><tr><td align="center" style="padding:0;">
<table ${TB} class="wrap" width="640" bgcolor="${BLANCO}" style="width:640px;max-width:640px;background-color:${BLANCO};">
${o}</table>
</td></tr></table>
</body>
</html>
`
  return { asunto, html, texto: textoPlano(m, d), enlaces }
}

/** Versión sin formato: la piden los filtros de spam y algunos programas de correo. */
function textoPlano(m: ContenidoMail, d: DatosRender): string {
  const partes = m.bloques.map((b) => {
    switch (b.tipo) {
      case 'imagen': return b.alt
      case 'puntos': return b.items.map((i) => `- ${i.titulo}: ${i.texto}`).join('\n')
      case 'tabla': return [b.titulo, ...b.filas.slice(1).map((f) => `- ${f.join(' | ')}`)].join('\n')
      case 'lista': return [b.titulo, ...b.items.map((i) => `- ${i}`)].join('\n')
      default: return b.texto
    }
  })
  return personalizar(
    [m.titulo, 'Hola, [nombre]:', ...partes, m.proximo, `WhatsApp: https://wa.me/${WHATSAPP_ALIPRO}`,
      'Rodolfo Romero\nPresidente de ALIPRO\nhttps://alipro.com.ar', `${m.motivo} Para darte de baja: ${d.urlBaja}`].filter(Boolean).join('\n\n'),
    d,
  )
}

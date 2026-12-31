/** Prepara el código HTML de un mail para mandarlo: completa los datos del lead, la baja y los enlaces. */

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

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', bull: '•', hellip: '…', ndash: '–', mdash: '—',
  laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', iquest: '¿', iexcl: '¡', deg: '°', copy: '©', reg: '®', euro: '€',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', uuml: 'ü', ntilde: 'ñ',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Uuml: 'Ü', Ntilde: 'Ñ',
}
const codigo = (n: number, original: string) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : original)
const decodificar = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (e, dec?: string, hex?: string, nombre?: string) =>
    dec ? codigo(Number(dec), e) : hex ? codigo(parseInt(hex, 16), e) : ENTIDADES[nombre!] ?? e)

/** "MARÍA laura pérez" → "María". Vacío si no parece un nombre. */
export function primerNombre(nombre: string | null): string {
  const p = nombre?.trim().split(/\s+/)[0] ?? ''
  if (!/^\p{L}[\p{L}'’-]+$/u.test(p)) return ''
  return p.charAt(0).toLocaleUpperCase('es') + p.slice(1).toLocaleLowerCase('es')
}

/** Reemplaza [nombre] y [empresa]. Sin dato, saca también la coma que quedaría colgando. */
export function personalizar(s: string, d: { nombre: string | null; empresa?: string | null }, codificar = (v: string) => v): string {
  const poner = (t: string, campo: string, valor: string) =>
    valor
      ? t.replaceAll(`[${campo}]`, () => codificar(valor))
      : t.replace(new RegExp(`,?[ \\t]*\\[${campo}\\]`, 'g'), '')
  return poner(poner(s, 'nombre', primerNombre(d.nombre)), 'empresa', d.empresa?.trim() ?? '')
}

const ENLACE = /<(?:a|area)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
const HREF = /(\shref\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i

/** Cambia el destino de cada enlace; recibe y devuelve la dirección sin codificar. */
const cambiarEnlaces = (html: string, fn: (destino: string) => string) =>
  html.replace(ENLACE, (tag) => tag.replace(HREF, (_, antes: string, a?: string, b?: string, c?: string) =>
    `${antes}"${esc(fn(decodificar(a ?? b ?? c ?? '').trim()))}"`))

/** Un pedazo de código sin página alrededor también vale. */
const conPagina = (html: string) =>
  /<(html|body)\b/i.test(html)
    ? html
    : `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body style="margin:0;padding:0;">
${html}
</body>
</html>
`

function alPrincipio(html: string, x: string): string {
  for (const marca of [/<body\b(?:"[^"]*"|'[^']*'|[^'">])*>/i, /<\/head>/i, /<html\b[^>]*>/i]) {
    if (marca.test(html)) return html.replace(marca, (m) => m + x)
  }
  return x + html
}

/** Justo antes del cierre; si el código no cierra la página, se cierra acá. */
export function alFinal(html: string, x: string): string {
  const i = html.toLowerCase().lastIndexOf('</body>')
  if (i >= 0) return html.slice(0, i) + x + html.slice(i)
  return `${html.replace(/<\/html>\s*$/i, '')}${x}</body></html>`
}

const PIE_BAJA = '<p style="margin:0;padding:20px;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#6A7076;">Si no querés recibir más mails, podés <a href="[link_baja]" style="color:#6A7076;">darte de baja</a>.</p>'

export function armarMail(mail: { asunto: string; previo: string; html: string }, d: DatosRender): MailArmado {
  // Algunos editores codifican los corchetes o les ponen http:// adelante
  let html = conPagina(mail.html).replace(/(?:https?:\/\/)?(?:\[|%5B)link_baja(?:\]|%5D)/gi, '[link_baja]')
  if (!html.includes('[link_baja]')) html = alFinal(html, PIE_BAJA)
  html = cambiarEnlaces(html, (u) => personalizar(u, d, encodeURIComponent).replaceAll('[link_baja]', () => d.urlBaja))
  html = personalizar(html, d, esc)
    .replaceAll('[link_baja]', () => esc(d.urlBaja))
    .replace(/(\s(?:src|background)\s*=\s*["'])\/(?!\/)/gi, (_, a: string) => `${a}${d.baseUrl}/`)
    .replace(/(url\(\s*["']?)\/(?!\/)/gi, (_, a: string) => `${a}${d.baseUrl}/`)
  const texto = textoPlano(html)

  const enlaces: string[] = []
  html = cambiarEnlaces(html, (u) => {
    if (!/^https?:\/\//i.test(u) || u === d.urlBaja) return u
    const n = enlaces.push(u) - 1
    return d.enlace ? d.enlace(u, n) : u
  })
  const previo = personalizar(mail.previo, d)
  if (previo) html = alPrincipio(html, `\n<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;">${esc(previo)}</div>`)
  return { asunto: personalizar(mail.asunto, d), html, texto, enlaces }
}

/** Versión sin formato: la piden los filtros de spam y algunos programas de correo. */
function textoPlano(html: string): string {
  const conTexto = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<img\b[^>]*?\salt\s*=\s*"([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<a\b[^>]*?\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u: string, t: string) => (/^(#|$)/.test(u) || t.includes(u) ? t : `${t} (${u})`))
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>|<\/(tr|li|div)>/gi, '\n')
    .replace(/<\/(p|h[1-6]|table|ul|ol)>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
  return decodificar(conTexto).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Cosas del código que conviene saber antes de mandarlo. */
export function avisosHtml(html: string): string[] {
  const avisos: string[] = []
  const kb = Math.round(new TextEncoder().encode(html).length / 1024)
  const fuentes = [...html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]!)
  const locales = fuentes.filter((s) => !/^(https?:|\/|data:|cid:|\[)/i.test(s))
  if (locales.length) avisos.push(`${locales.length === 1 ? 'Hay una imagen que apunta' : `Hay ${locales.length} imágenes que apuntan`} a un archivo de la computadora (${locales[0]}). Subila con "Subir imagen" y reemplazá esa dirección.`)
  if (fuentes.some((s) => /^data:/i.test(s))) avisos.push('Tiene imágenes pegadas dentro del código. Gmail no las muestra: subilas con "Subir imagen".')
  if (kb > 100) avisos.push(`Pesa ${kb} KB. Gmail corta los mails de más de 102 KB.`)
  if (/<(script|form|video|iframe)\b/i.test(html)) avisos.push('Los correos no muestran scripts, formularios ni videos incrustados.')
  if (html.trim() && !/(\[|%5B)link_baja(\]|%5D)/i.test(html)) avisos.push('No tiene [link_baja]: se agrega solo un enlace de baja al final.')
  return avisos
}

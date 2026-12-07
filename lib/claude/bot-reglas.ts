/**
 * Señales del bot calificador, sin DB (testeable):
 * - marcadores que el modelo deja en su respuesta ([LISTA_ESPERA: x], [FOTO: cat])
 * - detección determinista sobre el mensaje de la persona (pide reunión, pide fotos)
 * - categorías de la galería de medios
 */

export const CATEGORIAS_BOT_MEDIA = ['producto_terminado', 'flow_pack_cristal', 'bobina_impresa', 'planta'] as const
export type CategoriaBotMedia = (typeof CATEGORIAS_BOT_MEDIA)[number]

export const LABEL_CATEGORIA: Record<CategoriaBotMedia, string> = {
  producto_terminado: 'Producto terminado',
  flow_pack_cristal: 'Flow pack cristal',
  bobina_impresa: 'Bobina impresa (packaging personalizado)',
  planta: 'Planta / fábrica',
}

export function esCategoriaBotMedia(valor: string): valor is CategoriaBotMedia {
  return (CATEGORIAS_BOT_MEDIA as readonly string[]).includes(valor)
}

/** Máximo de medios que manda el bot por turno. */
export const MAX_MEDIOS_POR_TURNO = 2

export const LISTA_ESPERA_MARKER = '[LISTA_ESPERA:'
export const FOTO_MARKER = '[FOTO:'

const RE_LISTA_ESPERA = /\[LISTA_ESPERA:\s*([^\]]+?)\s*\]/gi
const RE_FOTO = /\[FOTO:\s*([a-z_ ]+?)\s*\]/gi

export type SenalesRespuesta = {
  /** Texto sin marcadores (todavía puede traer [HANDOFF] / [RESUMEN]) */
  texto: string
  /** Productos que la persona pidió y no hacemos (uno por marcador, sin repetir) */
  listaEspera: string[]
  /** Categorías de medios que el bot quiere mandar, en orden, sin repetir */
  medios: CategoriaBotMedia[]
}

/** Saca los marcadores [LISTA_ESPERA: ...] y [FOTO: ...] de la respuesta del modelo. */
export function extraerSenales(respuesta: string): SenalesRespuesta {
  const listaEspera: string[] = []
  const medios: CategoriaBotMedia[] = []

  let texto = respuesta.replace(RE_LISTA_ESPERA, (_m, p: string) => {
    const producto = p.replace(/\s+/g, ' ').trim()
    if (producto && !listaEspera.some((x) => x.toLowerCase() === producto.toLowerCase())) listaEspera.push(producto)
    return ''
  })
  texto = texto.replace(RE_FOTO, (_m, c: string) => {
    const cat = c.trim().toLowerCase().replace(/\s+/g, '_')
    if (esCategoriaBotMedia(cat) && !medios.includes(cat)) medios.push(cat)
    return ''
  })

  texto = quitarCorchetesInternos(texto)

  return {
    texto: texto.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
    listaEspera,
    medios: medios.slice(0, MAX_MEDIOS_POR_TURNO),
  }
}

/** Marcadores que procesa el sistema más adelante: se dejan pasar. */
const RE_MARCADOR_SISTEMA = /^\s*(?:HANDOFF|RESUMEN|MUESTRA|PEDIDO)\b/i

/**
 * El modelo a veces escribe notas para sí mismo o placeholders entre corchetes
 * ("[Nota interna: ...]", "[Generando propuestas...]", "[foto del envoltorio]")
 * que llegaban al cliente. Se borra todo lo que esté entre corchetes salvo los
 * marcadores del sistema.
 */
export function quitarCorchetesInternos(texto: string): string {
  return texto
    .replace(/\[([^\]\n]{0,400})\]/g, (m, dentro: string) => (RE_MARCADOR_SISTEMA.test(dentro) ? m : ''))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,!?])/g, '$1')
}

const RE_REUNION = [
  // "llamada", "llamame", "pueden llamarme", "llamá". No "se llama X" / "me llamo X".
  /\bllamad[ao]s?\b/i,
  /\bllam(?:ame|arme|enme|á|ar(?:nos|los|la|lo)?)\b/i,
  /\bme (?:pueden|podr[ií]an|podés|puede) llamar\b/i,
  /\breuni[oó]n(?:es)?\b/i,
  /\breunirnos\b|\bjuntarnos\b|\bjuntarme\b/i,
  /\bvisit(?:a|ar|arlos|arla|arme|en)\b/i,
  /\bpasar (?:por|a ver) (?:la )?(?:planta|f[aá]brica)\b/i,
  /\bconocer (?:la )?(?:planta|f[aá]brica)\b/i,
  /\bvideo ?llamada\b|\bmeet\b|\bzoom\b/i,
  /\bpor tel[eé]fono\b|\btelef[oó]nicamente\b/i,
  /\bcoordinar (?:una )?(?:llamada|reuni[oó]n|visita)\b/i,
]

/** La persona pide que la llamen, una visita o una reunión. */
export function detectarPedidoReunion(texto: string | null | undefined): boolean {
  if (!texto) return false
  const t = texto.normalize('NFC')
  return RE_REUNION.some((re) => re.test(t))
}

const RE_PIDE_FOTO =
  /\b(fotos?|fotitos?|im[aá]ge?n(?:es)?|videos?|ver (?:el|los|un|una|c[oó]mo (?:es|son|queda|quedan))|mostr(?:ame|arme|ar|an)|muestra(?:s|me)?|cat[aá]logo)\b/i

/**
 * La persona pide ver el producto / el packaging / la planta. Devuelve las
 * categorías más relevantes según lo que nombró (producto terminado si no
 * dice nada específico), o null si no está pidiendo ver nada.
 */
export function detectarPedidoMedios(texto: string | null | undefined): CategoriaBotMedia[] | null {
  if (!texto || !RE_PIDE_FOTO.test(texto)) return null
  const t = texto.toLowerCase()
  const cats: CategoriaBotMedia[] = []
  if (/\bbobina|impres[oa]|personalizad[oa]|con (?:mi|nuestra|su) marca|dise[ñn]o propio/.test(t)) cats.push('bobina_impresa')
  if (/\bflow ?pack|cristal|transparente|packaging|envase|envoltorio|empaque/.test(t)) cats.push('flow_pack_cristal')
  if (/\bplanta|f[aá]brica|instalaciones|producci[oó]n|m[aá]quina/.test(t)) cats.push('planta')
  if (cats.length === 0 || /\bproducto|alfajor|terminado|queda|quedan/.test(t)) cats.unshift('producto_terminado')
  return [...new Set(cats)].slice(0, MAX_MEDIOS_POR_TURNO)
}

const RE_72HS = /\b72\s*(?:hs\.?|horas?|h)\s*h[aá]biles\b/gi

/** Cualquier "72 hs hábiles" que haya quedado en el prompt pasa al plazo configurado. */
export function reemplazarPlazoPropuesta(prompt: string, plazo: string): string {
  const p = plazo.trim()
  if (!p) return prompt
  return prompt.replace(RE_72HS, p)
}

export type MedioGaleria = {
  id: string
  categoria: CategoriaBotMedia
  titulo: string
  r2Key: string
  mimeType: string
  orden: number
}

/**
 * Elige hasta `max` medios: el primero (por orden) de cada categoría pedida;
 * si se pidió una sola categoría y tiene más de un medio, manda los dos primeros.
 */
export function elegirMedios(
  disponibles: readonly MedioGaleria[],
  categorias: readonly CategoriaBotMedia[],
  max: number = MAX_MEDIOS_POR_TURNO,
): MedioGaleria[] {
  const porCategoria = (c: CategoriaBotMedia) =>
    disponibles.filter((m) => m.categoria === c).sort((a, b) => a.orden - b.orden)

  const elegidos: MedioGaleria[] = []
  for (const c of categorias) {
    const primero = porCategoria(c)[0]
    if (primero && !elegidos.includes(primero)) elegidos.push(primero)
    if (elegidos.length >= max) return elegidos
  }
  if (elegidos.length === 1 && categorias.length === 1) {
    const segundo = porCategoria(categorias[0]!)[1]
    if (segundo) elegidos.push(segundo)
  }
  return elegidos.slice(0, max)
}

/** Única dirección de la planta. El modelo tiende a inventar otras si no se la damos. */
export const DIRECCION_FABRICA = 'José Ignacio de la Rosa 6276, Mataderos, CABA'

/** Productos que no se hacen por ahora, además de los que se cargan en Ajustes → Bot. */
export const PRODUCTOS_EXCLUIDOS_FIJOS: readonly string[] = ['productos congelados']

/** Lista de Ajustes + los fijos, sin repetidos (comparación sin mayúsculas ni espacios de más). */
export function conProductosExcluidosFijos(configurados: readonly string[] | null | undefined): string[] {
  const vistos = new Set<string>()
  const salida: string[] = []
  for (const p of [...(configurados ?? []), ...PRODUCTOS_EXCLUIDOS_FIJOS]) {
    const limpio = p.trim()
    const clave = limpio.toLowerCase()
    if (!limpio || vistos.has(clave)) continue
    vistos.add(clave)
    salida.push(limpio)
  }
  return salida
}

/**
 * Datos duros que el bot no puede inventar ni "acomodar" para quedar bien:
 * colores de envoltorio, dirección de la planta y lo que no hacemos. Va en el
 * prompt de calificación y en el de post-propuesta.
 */
/** Mínimo mensual para hacer una receta / galletita exclusiva de un cliente. */
export const MINIMO_RECETA_PERSONALIZADA_MES = 10_000
const MINIMO_RECETA_TEXTO = String(MINIMO_RECETA_PERSONALIZADA_MES).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

export function armarSeccionDatosFijos(): string {
  return [
    '## Datos fijos (no inventes ni prometas otra cosa)',
    '- Envoltorio / film del flow pack: hay DOS opciones nada más, cristal (transparente) o negro mate. NO existe film blanco ' +
      'ni de ningún otro color. El negro mate es metalizado por dentro: si el chocolate se derrite un poco no se nota (en el ' +
      'cristal sí), por eso de diciembre a marzo conviene el negro. Si piden otro color, decí que no: solo cristal o negro mate ' +
      '(o la bobina impresa con su marca, que es otra cosa). Nunca digas "no hay problema" con un color que no sea esos dos.',
    `- La planta está en ${DIRECCION_FABRICA}. Es la ÚNICA dirección: si preguntan dónde queda la fábrica, dónde retirar ` +
      'o desde dónde se despacha, es esa. No des otra dirección, barrio ni localidad.',
    '- Productos congelados: por ahora NO hacemos nada congelado (ni alfajores ni otros productos). Si lo piden, decilo con ' +
      'amabilidad y ofrecé lo que sí hacemos. No digas que se puede evaluar ni que más adelante sí.',
    '- Chocolate: usamos SOLO baño de repostería, nunca cobertura de chocolate. No lo menciones por tu cuenta; ' +
      'aclaralo únicamente si te preguntan qué chocolate usamos o si es cobertura o baño. Nunca digas que es cobertura.',
    '- Receta e ingredientes: nosotros compramos todo y horneamos las tapas; el cliente NO trae ingredientes ni materias ' +
      'primas (ni su dulce de leche, ni sus tapas, ni conservantes). Por defecto fabricamos con nuestra receta: lo que ' +
      'personaliza es su marca y el packaging.',
    `- Receta personalizada (tapa / galletita propia, sabor, receta del cliente o desarrollo a medida): SÍ se puede, pero ` +
      `solo desde ${MINIMO_RECETA_TEXTO} alfajores POR MES, porque esa galletita se ` +
      'produce solo para ese cliente. Decilo siempre con el número. Si llega a ese volumen por mes, decile que lo vemos con ' +
      'el equipo, anotá en el [RESUMEN] "Receta personalizada: sí (<unidades por mes>)" y derivá: no prometas costos, ' +
      'plazos de desarrollo ni que la receta queda "tal cual". Si no llega, ofrecé con amabilidad arrancar con nuestra ' +
      `receta y contale que la personalizada se habilita desde ${MINIMO_RECETA_TEXTO} ` +
      'por mes. Nunca digas otro mínimo (ni 1.000, ni 5.000, ni 20.000) y no hables de NDA. Esta regla reemplaza cualquier ' +
      'otra indicación sobre recetas.',
    '- Alfajores: solo simples (NO triples) y el relleno es siempre dulce de leche. Gramajes: solo los que figuran como ' +
      'opciones para cotizar; no ofrezcas ni aceptes otros (45, 50, 65 g, etc.).',
    '- Mínimos: film genérico (cristal o negro mate) desde 300 unidades en total por pedido, y se pueden mezclar sabores libremente (por ejemplo ' +
      '150 negros y 150 blancos). Bobina impresa desde 1.000 unidades, nunca menos, con hasta 2 sabores (un diseño por ' +
      'sabor). Si alguien quiere bobina con menos de 1.000, decile que para esa cantidad va film genérico con su etiqueta.',
    '- Bobina impresa: mínimo de impresión 100 kg (50 kg para negro y 50 kg para blanco), a unos USD 14 por kg: inversión ' +
      'por única vez de aprox. USD 1.400 (en dólares), rinde unos 100.000 alfajores. Si el cliente duda o no quiere invertir ' +
      '("lo veo", "es mucho"), ofrecé enseguida arrancar con film genérico sin inversión y pasar a bobina cuando crezca. ' +
      'No insistas con la bobina.',
    '- Plazos: la bobina impresa tarda de 30 a 40 días en fabricarse y el RNPA unos 30 días. Si quiere tener el producto ' +
      'para una fecha, usá estos plazos para mostrarle cuándo le conviene arrancar.',
    '- Margen de reventa: si pregunta a cuánto lo puede vender o qué margen le queda, lo habitual en fasón es que él le ' +
      'cargue un 20% a nuestro precio al venderle al comercio, y que el comercio le cargue entre un 30% y un 50% al ' +
      'público. Si ya tiene un precio nuestro, mostrale la cuenta con números. No prometas ganancias.',
    '- Si dice que lo retoma más adelante con una fecha ("en febrero", "después de las fiestas", "la próxima temporada"): ' +
      'respondé corto que perfecto, que le escribimos a mediados de esa fecha, y no hagas más preguntas ni insistas.',
    '- Etiquetas: nosotros NO etiquetamos. Con film genérico, la etiqueta con su marca la hace y la pega el cliente.',
    '- RNPA: NO está incluido en el precio. Cuesta $250.000 por producto (alfajor negro y blanco son 2 productos), lo ' +
      'gestionamos nosotros a nombre de su marca y tarda unos 30 días. Nunca digas que está incluido o que no tiene costo.',
    '- Vencimiento (vida útil): 90 días. Producción: 72 hs hábiles desde que entra la seña del 50%. No des otros plazos.',
    '- La muestra es SIN CARGO (2 negros, 2 blancos y 2 de maicena). Se retira en planta o se envía por Vía Cargo; ese ' +
      'envío lo paga el cliente al retirar en la sucursal, pero mencionalo SOLO si pregunta por el envío o su costo. ' +
      'Nunca digas que no damos muestras ni que la muestra es comprar 300 unidades.',
    '- Galletitas y cookies: por ahora no tomamos pedidos; la línea nueva arranca después de marzo de 2027. Si preguntan, decilo y ' +
      'ofrecé alfajores. No digas otro año.',
    '- Nunca nombres marcas ni clientes para los que fabricamos.',
    '- No prometas lo que no podés hacer vos desde este chat: no digas "te llamo", "te mando las fotos cuando llego a la ' +
      'oficina", "te paso una nueva propuesta en 72 hs", "la muestra ya salió" ni nombres a otra persona que lo va a ' +
      'llamar (vos sos Teo). Si piden una llamada, fotos que no tenés o algo que tiene que hacer el equipo, decí que le ' +
      'pasás el pedido al equipo y que le responden por este chat.',
    '- Si el cliente ya confirmó algo (packaging, inversión, cantidad), no se lo vuelvas a preguntar. Un "te cierra?" por ' +
      'tema, una sola vez.',
    '- Nunca escribas notas internas, instrucciones ni texto entre corchetes: todo lo que escribís lo lee el cliente.',
  ].join('\n')
}

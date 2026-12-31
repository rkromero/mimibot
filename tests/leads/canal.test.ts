import { describe, expect, it } from 'vitest'
import { origenWhatsapp, separarRefWeb, tagCanal } from '@/lib/leads/canal'

describe('origenWhatsapp', () => {
  it('anuncio, publicación y directo', () => {
    expect(origenWhatsapp({ source_type: 'ad', source_id: '12', headline: 'Tu marca' })).toEqual({
      canal_origen: 'Meta Ads', anuncio_id: '12', anuncio_titulo: 'Tu marca',
    })
    expect(origenWhatsapp({ source_type: 'post' })['canal_origen']).toBe('Facebook o Instagram')
    expect(origenWhatsapp(undefined)).toEqual({ canal_origen: 'WhatsApp directo' })
  })

  it('quien vuelve conserva la fuente que lo trajo, salvo que llegue por un anuncio', () => {
    const previo = { canal_origen: 'Google Ads', utm_campaign: 'fason', lead_grade: 'A', camino: 'bot' }
    expect(origenWhatsapp(undefined, previo)).toEqual({ canal_origen: 'Google Ads', utm_campaign: 'fason' })
    expect(origenWhatsapp({ source_type: 'ad' }, previo)).toEqual({ canal_origen: 'Meta Ads' })
    expect(origenWhatsapp(undefined, {})).toEqual({ canal_origen: 'WhatsApp directo' })
  })
})

describe('tagCanal', () => {
  it.each([
    ['Meta Ads', 'canal-meta-ads'],
    ['Google Ads', 'canal-google-ads'],
    ['Buscador', 'canal-buscador'],
    ['Directo', 'canal-directo'],
  ])('%s → %s', (canal, tag) => expect(tagCanal({ canal_origen: canal })).toBe(tag))

  it('sin canal o con uno desconocido no etiqueta', () => {
    expect(tagCanal({})).toBeNull()
    expect(tagCanal({ canal_origen: 'cualquiera' })).toBeNull()
    expect(tagCanal({ canal_origen: 'constructor' })).toBeNull()
    expect(tagCanal({ canal_origen: 3 })).toBeNull()
  })
})

describe('botón de WhatsApp de la web', () => {
  const entrada = 'Botón de WhatsApp de la web'

  it('separa la referencia del mensaje', () => {
    expect(separarRefWeb('Hola ALIPRO, quiero cotizar. [Ref. web: GA busqueda-fason]\nProducto: Alfajores')).toEqual({
      texto: 'Hola ALIPRO, quiero cotizar.\nProducto: Alfajores',
      ref: { canal: 'Google Ads', campania: 'busqueda-fason' },
    })
    expect(separarRefWeb('Hola [Ref. web: DI]').ref).toEqual({ canal: 'Directo' })
    expect(separarRefWeb('Hola [Ref. web: ZZ]').ref).toEqual({ canal: 'Otro' })
    expect(separarRefWeb('Hola, quiero cotizar')).toEqual({ texto: 'Hola, quiero cotizar', ref: null })
    expect(separarRefWeb(null)).toEqual({ texto: null, ref: null })
  })

  it('guarda el origen de la visita y por dónde entró', () => {
    expect(origenWhatsapp(undefined, undefined, { canal: 'Google Ads', campania: 'busqueda-fason' })).toEqual({
      canal_origen: 'Google Ads', utm_campaign: 'busqueda-fason', entrada,
    })
    expect(origenWhatsapp(undefined, {}, { canal: 'Directo' })).toEqual({ canal_origen: 'Directo', entrada })
  })

  it('una visita directa no borra la fuente anterior; una identificada sí la reemplaza', () => {
    const previo = { canal_origen: 'Meta Ads', utm_campaign: 'x' }
    expect(origenWhatsapp(undefined, previo, { canal: 'Directo' })).toEqual({ ...previo, entrada })
    expect(origenWhatsapp(undefined, previo, { canal: 'Buscador' })).toEqual({ canal_origen: 'Buscador', entrada })
  })
})

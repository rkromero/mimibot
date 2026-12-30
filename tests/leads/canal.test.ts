import { describe, expect, it } from 'vitest'
import { origenWhatsapp, tagCanal } from '@/lib/leads/canal'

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

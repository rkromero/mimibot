import { describe, it, expect } from 'vitest'
import {
  queHacerMensajeNoEntregado,
  esRespuestaNuestra,
  mensajeClienteSinRespuesta,
  nivelSinRespuesta,
  textoAvisoSoloPlantilla,
  ultimoMensajeAntesDePlantilla,
  type MensajeParaRespuesta,
} from '@/lib/followup/sin-respuesta'
import { diasCalendarioAR, plantillaDiceAyer } from '@/lib/followup/propuesta'

const t = (iso: string) => new Date(iso)
function cliente(body: string, sentAt: string): MensajeParaRespuesta {
  return { senderType: 'contact', contentType: 'text', direction: 'inbound', body, sentAt: t(sentAt) }
}
function nuestro(senderType: 'agent' | 'bot', contentType: string, sentAt: string): MensajeParaRespuesta {
  return { senderType, contentType, direction: 'outbound', body: 'x', sentAt: t(sentAt) }
}

describe('esRespuestaNuestra', () => {
  it('texto del vendedor o del bot cuenta; plantillas y notas internas no', () => {
    expect(esRespuestaNuestra(nuestro('agent', 'text', '2026-11-01T10:00:00Z'))).toBe(true)
    expect(esRespuestaNuestra(nuestro('bot', 'text', '2026-11-01T10:00:00Z'))).toBe(true)
    expect(esRespuestaNuestra(nuestro('agent', 'document', '2026-11-01T10:00:00Z'))).toBe(true)
    expect(esRespuestaNuestra(nuestro('agent', 'template', '2026-11-01T10:00:00Z'))).toBe(false)
    expect(esRespuestaNuestra(nuestro('bot', 'internal_note', '2026-11-01T10:00:00Z'))).toBe(false)
  })
})

describe('mensajeClienteSinRespuesta', () => {
  it('devuelve el primero de la tanda que nadie contestó', () => {
    const r = mensajeClienteSinRespuesta([
      nuestro('bot', 'text', '2026-11-01T10:00:00Z'),
      cliente('cuánto sale el envío?', '2026-11-01T11:00:00Z'),
      cliente('hola?', '2026-11-01T15:00:00Z'),
    ])
    expect(r?.sentAt).toEqual(t('2026-11-01T11:00:00Z'))
  })

  it('null si lo último es nuestro, aunque vengan desordenados', () => {
    expect(
      mensajeClienteSinRespuesta([
        nuestro('agent', 'text', '2026-11-01T12:00:00Z'),
        cliente('cuánto sale el envío?', '2026-11-01T11:00:00Z'),
      ]),
    ).toBeNull()
  })

  it('una plantilla nuestra no contesta lo que preguntó', () => {
    const r = mensajeClienteSinRespuesta([
      cliente('me pasás el precio de 70 g?', '2026-11-01T11:00:00Z'),
      nuestro('agent', 'template', '2026-11-03T11:00:00Z'),
    ])
    expect(r?.body).toBe('me pasás el precio de 70 g?')
  })

  it('un "gracias" al final no pide respuesta', () => {
    expect(
      mensajeClienteSinRespuesta([
        nuestro('bot', 'text', '2026-11-01T10:00:00Z'),
        cliente('gracias', '2026-11-01T10:05:00Z'),
      ]),
    ).toBeNull()
  })
})

describe('ultimoMensajeAntesDePlantilla', () => {
  const charla = [
    cliente('no me mandaste el de maizena', '2026-12-10T11:00:00Z'),
    cliente('la próxima semana hablamos', '2026-12-10T12:00:00Z'),
  ]

  it('con una plantilla después del cliente devuelve lo último que escribió, para citarlo en el aviso', () => {
    const r = ultimoMensajeAntesDePlantilla([nuestro('bot', 'template', '2026-12-12T11:00:00Z'), ...charla])
    expect(r?.body).toBe('la próxima semana hablamos')
    expect(textoAvisoSoloPlantilla(r!)).toContain('"la próxima semana hablamos"')
  })

  it('null si el cliente tiene la última palabra, aunque haya una plantilla antes o una nota después', () => {
    expect(ultimoMensajeAntesDePlantilla(charla)).toBeNull()
    expect(
      ultimoMensajeAntesDePlantilla([
        nuestro('bot', 'template', '2026-12-09T11:00:00Z'),
        ...charla,
        nuestro('bot', 'internal_note', '2026-12-12T11:00:00Z'),
      ]),
    ).toBeNull()
  })
})

describe('nivelSinRespuesta', () => {
  const desde = t('2026-11-01T10:00:00Z')
  it('aviso a las 3 hs, urgente al día, nada después de 2 semanas', () => {
    expect(nivelSinRespuesta(desde, t('2026-11-01T12:00:00Z'))).toBeNull()
    expect(nivelSinRespuesta(desde, t('2026-11-01T13:00:00Z'))).toBe('aviso')
    expect(nivelSinRespuesta(desde, t('2026-11-02T10:00:00Z'))).toBe('urgente')
    expect(nivelSinRespuesta(desde, t('2026-11-20T10:00:00Z'))).toBeNull()
  })
})

describe('plantilla que dice "ayer"', () => {
  it('detecta la palabra y cuenta días calendario en hora argentina', () => {
    expect(plantillaDiceAyer('Hola! ¿Pudiste ver la cotización que te mandé ayer?')).toBe(true)
    expect(plantillaDiceAyer('¿Pudiste ver la cotización?')).toBe(false)
    // 23:30 AR del 1 → 10:00 AR del 2: es "ayer"
    expect(diasCalendarioAR(t('2026-11-02T02:30:00Z'), t('2026-11-02T13:00:00Z'))).toBe(1)
    // 10:00 AR → 22:00 AR del mismo día: no es "ayer"
    expect(diasCalendarioAR(t('2026-11-02T13:00:00Z'), t('2026-11-03T01:00:00Z'))).toBe(0)
    expect(diasCalendarioAR(t('2026-11-01T13:00:00Z'), t('2026-11-04T13:00:00Z'))).toBe(3)
  })
})

describe('queHacerMensajeNoEntregado', () => {
  it('límite de marketing de Meta: no sugiere reenviar', () => {
    const t = queHacerMensajeNoEntregado('This message was not delivered to maintain healthy ecosystem engagement.')
    expect(t).toContain('límite de Meta')
    expect(t).toContain('No la reenvíes hoy')
  })
  it('número en experimento de Meta', () => {
    expect(queHacerMensajeNoEntregado("User's number is part of an experiment")).toContain('experimento')
  })
  it('undeliverable: revisar el teléfono', () => {
    expect(queHacerMensajeNoEntregado('Message undeliverable')).toContain('revisá el teléfono')
  })
  it('otros errores: el texto de siempre', () => {
    expect(queHacerMensajeNoEntregado(null)).toContain('reenvialo o escribile a mano')
  })
})

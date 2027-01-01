import { describe, it, expect } from 'vitest'
import { esperaDelLead } from '@/lib/leads/espera'

const ahora = new Date('2027-01-10T12:00:00Z')
const hace = (horas: number) => new Date(ahora.getTime() - horas * 3_600_000)
const lead = (direction: string, horas: number, botEnabled = false, body = 'Cuánto tarda?') =>
  ({ isOpen: true, botEnabled, createdAt: hace(500), lastMessage: { body, direction, sentAt: hace(horas) } })
const tipo = (l: Parameters<typeof esperaDelLead>[0]) => esperaDelLead(l, ahora)?.tipo ?? null

describe('esperaDelLead', () => {
  it('rojo si lo último lo escribió el cliente y no hay bot', () => {
    expect(esperaDelLead(lead('inbound', 5), ahora)).toEqual({ tipo: 'responder', texto: 'Espera respuesta hace 5 h' })
  })
  it('con el bot prendido es gris, salvo que el bot no haya contestado', () => {
    expect(tipo(lead('inbound', 0.1, true))).toBe('bot')
    expect(tipo(lead('inbound', 2, true))).toBe('responder')
  })
  it('un "gracias" no pide respuesta', () => {
    expect(tipo(lead('inbound', 5, false, 'Muchas gracias!'))).toBeNull()
  })
  it('amarillo a los tres días sin hablar', () => {
    expect(tipo(lead('outbound', 48))).toBeNull()
    expect(esperaDelLead(lead('outbound', 96), ahora)).toEqual({ tipo: 'frenado', texto: '4 días sin contacto' })
  })
  it('los cerrados no tienen estado', () => {
    expect(tipo({ ...lead('inbound', 5), isOpen: false })).toBeNull()
  })
})

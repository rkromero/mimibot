import { describe, it, expect, vi } from 'vitest'

vi.mock('@/db', () => ({ db: {} }))

import { resolverVigente, sinReemplazadas, REEMPLAZOS_UTILIDAD } from '@/lib/whatsapp/reemplazos'

const mk = (name: string, status = 'APPROVED', category = 'UTILITY', language = 'es') => ({ name, language, status, category })

describe('resolverVigente', () => {
  it('usa la de marketing mientras el reemplazo no está aprobado', () => {
    expect(resolverVigente('propuesta_vence', 'es', [mk('propuesta_vence', 'APPROVED', 'MARKETING'), mk('aviso_vencimiento_cotizacion', 'PENDING')]))
      .toBe('propuesta_vence')
  })
  it('pasa al reemplazo apenas Meta lo aprueba como utilidad', () => {
    expect(resolverVigente('propuesta_vence', 'es', [mk('aviso_vencimiento_cotizacion')])).toBe('aviso_vencimiento_cotizacion')
  })
  it('si Meta aprobó el reemplazo pero como marketing, no lo usa', () => {
    expect(resolverVigente('ultimo_seguimiento', 'es', [mk('cierre_solicitud', 'APPROVED', 'MARKETING')])).toBe('ultimo_seguimiento')
  })
  it('respeta el idioma', () => {
    expect(resolverVigente('ultimo_seguimiento', 'es', [mk('cierre_solicitud', 'APPROVED', 'UTILITY', 'es_AR')])).toBe('ultimo_seguimiento')
  })
  it('las plantillas sin reemplazo quedan igual', () => {
    expect(resolverVigente('recordatorio_sena', 'es', [])).toBe('recordatorio_sena')
  })
})

describe('sinReemplazadas', () => {
  it('oculta solo las de marketing cuyo reemplazo está aprobado', () => {
    const plantillas = [
      mk('apertura_general', 'APPROVED', 'MARKETING'),
      mk('apertura_lead'),
      mk('propuesta_vence', 'APPROVED', 'MARKETING'),
      mk('aviso_vencimiento_cotizacion', 'PENDING'),
      mk('recordatorio_sena'),
    ]
    expect(sinReemplazadas(plantillas, plantillas).map((p) => p.name))
      .toEqual(['apertura_lead', 'propuesta_vence', 'aviso_vencimiento_cotizacion', 'recordatorio_sena'])
  })
  it('todo reemplazo es un nombre válido para Meta y distinto del original', () => {
    for (const [orig, nuevo] of Object.entries(REEMPLAZOS_UTILIDAD)) {
      expect(nuevo).toMatch(/^[a-z0-9_]+$/)
      expect(nuevo).not.toBe(orig)
    }
  })
})

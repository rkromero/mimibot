'use client'

import { useEffect, useSyncExternalStore } from 'react'

/**
 * Los avisos que se abren solos al entrar (llamadas, muestras, recompra) salen
 * de a uno y no encimados: cada uno pide turno y se ve el de menor orden.
 */
const pedidos = new Map<string, number>()
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())

function primero(): string | null {
  let id: string | null = null
  for (const [k, orden] of pedidos) if (id === null || orden < pedidos.get(id)!) id = k
  return id
}

function suscribir(f: () => void) {
  oyentes.add(f)
  return () => { oyentes.delete(f) }
}

export function useTurnoPopup(id: string, orden: number, quiere: boolean): boolean {
  useEffect(() => {
    if (!quiere) return
    pedidos.set(id, orden)
    avisar()
    return () => {
      pedidos.delete(id)
      avisar()
    }
  }, [id, orden, quiere])
  return useSyncExternalStore(suscribir, primero, () => null) === id
}

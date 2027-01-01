'use client'

import { useEffect, useState } from 'react'

/** El valor, recién cuando pasan `ms` sin que cambie: para no buscar en cada tecla. */
export function useDemorado<T>(valor: T, ms = 300): T {
  const [demorado, setDemorado] = useState(valor)
  useEffect(() => {
    const t = setTimeout(() => setDemorado(valor), ms)
    return () => clearTimeout(t)
  }, [valor, ms])
  return demorado
}

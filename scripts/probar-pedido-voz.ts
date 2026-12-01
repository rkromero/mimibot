/**
 * Prueba manual del pedido por voz contra Claude y la base real (no crea nada).
 * Uso: npx tsx scripts/probar-pedido-voz.ts "200 alfajores 70 gramos al cliente test"
 */
import 'dotenv/config'
import { armarBorradorPorVoz } from '@/lib/pedidos/voz/service'

const texto = process.argv.slice(2).join(' ').trim()
if (!texto) {
  console.error('Pasá el dictado como argumento')
  process.exit(1)
}

const user = { id: '00000000-0000-0000-0000-000000000000', role: 'admin' } as Parameters<typeof armarBorradorPorVoz>[0]['user']

async function main() {
  const inicio = Date.now()
  const borrador = await armarBorradorPorVoz({ user, texto, actual: null })
  console.log(JSON.stringify(borrador, null, 2))
  console.log(`(${((Date.now() - inicio) / 1000).toFixed(1)} s)`)
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1) })

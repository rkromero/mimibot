/** Carga los 90 mails y las 8 cadenas ya escritos la primera vez. */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { mailCadenas, mailPasos, mails } from '@/db/schema'
import { contenidoSchema } from './contenido'
import datos from './semilla.json'

let cargada = false

export async function asegurarSemilla(): Promise<void> {
  if (cargada) return
  await db.transaction(async (tx) => {
    // Dos pedidos a la vez no la cargan dos veces
    await tx.execute(sql`SELECT pg_advisory_xact_lock(930093)`)
    if (await tx.query.mails.findFirst({ columns: { id: true } })) return
    const filas = await tx
      .insert(mails)
      .values(datos.mails.map((m) => ({ ...m, contenido: contenidoSchema.parse(m.contenido) })))
      .returning({ id: mails.id, clave: mails.clave })
    const ids = new Map(filas.map((f) => [f.clave, f.id]))
    for (const [orden, c] of datos.cadenas.entries()) {
      const [cadena] = await tx
        .insert(mailCadenas)
        .values({ clave: c.clave, nombre: c.nombre, disparador: c.disparador, arquetipos: c.arquetipos, orden })
        .returning({ id: mailCadenas.id })
      await tx.insert(mailPasos).values(c.pasos.map((p) => ({ cadenaId: cadena!.id, mailId: ids.get(p.mail)!, dia: p.dia })))
    }
  })
  cargada = true
}

import { db } from '@/db'
import { whatsappTemplates } from '@/db/schema'
import { listMetaTemplates, planTemplateSync, parseMetaComponents } from '@/lib/whatsapp/templates'
import { eq, inArray } from 'drizzle-orm'

/**
 * Sincroniza la tabla local contra la WABA configurada actualmente.
 * - Actualiza estado, categoría, motivo de rechazo y formato del encabezado de
 *   las plantillas que existen en Meta (Meta puede pasar una de utilidad a
 *   marketing: la categoría tiene que seguir a la de Meta).
 * - Borra las locales que no existen en la WABA actual (quedaron de otra cuenta
 *   o fueron eliminadas en Meta): no se pueden usar para enviar, así que no deben listarse.
 * - Importa las que están en Meta y acá no (creadas desde el Administrador de
 *   WhatsApp, p. ej. con imagen en el encabezado), sin variables configuradas.
 *
 * Lo usa el botón Sincronizar de Ajustes y el scheduler (cada 30 minutos), así
 * las plantillas que Meta aprueba quedan disponibles sin tocar nada.
 */
export async function sincronizarPlantillas(createdBy: string | null): Promise<{ synced: number; deleted: number; imported: number }> {
  const metaTemplates = await listMetaTemplates()
  const local = await db
    .select({ id: whatsappTemplates.id, name: whatsappTemplates.name, language: whatsappTemplates.language })
    .from(whatsappTemplates)

  const plan = planTemplateSync(local, metaTemplates)
  const now = new Date()

  for (const { localId, meta } of plan.updates) {
    const contenido = parseMetaComponents(meta.components)
    await db
      .update(whatsappTemplates)
      .set({
        status: meta.status,
        ...(meta.category ? { category: meta.category } : {}),
        rejectedReason: meta.rejected_reason ?? null,
        metaTemplateId: meta.id,
        // Solo si Meta devolvió componentes: si no, no pisamos lo que hay
        ...(meta.components ? { headerFormat: contenido.headerFormat } : {}),
        syncedAt: now,
        updatedAt: now,
      })
      .where(eq(whatsappTemplates.id, localId))
  }

  // Resguardo: si Meta devolvió la lista vacía (cuenta mal configurada, falla
  // pasajera) no se borra todo lo local.
  const borrar = metaTemplates.length > 0 ? plan.deleteIds : []
  if (borrar.length > 0) {
    await db.delete(whatsappTemplates).where(inArray(whatsappTemplates.id, borrar))
  }

  if (plan.inserts.length > 0) {
    await db.insert(whatsappTemplates).values(
      plan.inserts.map((meta) => {
        const contenido = parseMetaComponents(meta.components)
        return {
          metaTemplateId: meta.id,
          name: meta.name,
          language: meta.language,
          category: meta.category ?? 'UTILITY',
          status: meta.status,
          rejectedReason: meta.rejected_reason ?? null,
          bodyText: contenido.bodyText,
          headerText: contenido.headerText,
          headerFormat: contenido.headerFormat,
          footerText: contenido.footerText,
          buttons: contenido.buttons as object[],
          variables: [] as object[],
          createdBy,
          syncedAt: now,
        }
      }),
    )
  }

  return { synced: plan.updates.length, deleted: borrar.length, imported: plan.inserts.length }
}

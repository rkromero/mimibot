import { comoAdmin, uuid } from '@/lib/mails/api'
import { cancelarCampana } from '@/lib/mails/campanas'

/** Cancela lo que todavía no salió. */
export const DELETE = (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  comoAdmin(async () => ({ cancelados: await cancelarCampana(uuid((await params).id)) }))

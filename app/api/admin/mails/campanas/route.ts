import { comoAdmin, leerCuerpo } from '@/lib/mails/api'
import { crearCampana, crearCampanaSchema, listarCampanas } from '@/lib/mails/campanas'

export const GET = () => comoAdmin(() => listarCampanas())
export const POST = (req: Request) => comoAdmin(async (user) => crearCampana(await leerCuerpo(req, crearCampanaSchema), user.id))

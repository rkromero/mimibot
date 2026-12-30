import { z } from 'zod'

/** Respuestas a las preguntas de la agenda, como las manda el CRM al agendar. */
export const respuestasSchema = z.array(z.object({
  pregunta: z.string().max(500),
  respuesta: z.string().trim().min(1).max(2000),
  posicion: z.number().int().min(0),
})).max(10)

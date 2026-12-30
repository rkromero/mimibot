/**
 * Prueba "bot o reunión". La web sortea 50/50 a los leads que aceptan la
 * inversión en bobina, ya tienen el monto y piden 3.000 unidades o más por mes,
 * y manda el resultado en el formulario:
 *  - camino: 'bot' (apertura automática como siempre) o 'reunion' (ve la agenda
 *    de Calendly y el bot no le escribe, reserve o no).
 *  - sorteo: 'Sí' si entró en el sorteo, 'No' si no. Para comparar los caminos
 *    hay que mirar solo los que tienen 'Sí'.
 *
 * Quedan en leads.customFields y como etiqueta del lead.
 */
export const TAG_CAMINO_BOT = 'prueba-bot'
export const TAG_CAMINO_REUNION = 'prueba-reunion'
export const TAG_REUNION_AGENDADA = 'reunion-agendada'

export function tagCamino(extras: Record<string, unknown>): string | null {
  if (extras['sorteo'] !== 'Sí') return null
  if (extras['camino'] === 'reunion') return TAG_CAMINO_REUNION
  if (extras['camino'] === 'bot') return TAG_CAMINO_BOT
  return null
}

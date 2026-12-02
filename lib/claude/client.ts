import Anthropic from '@anthropic-ai/sdk'

// Singleton para no crear instancias nuevas en cada request
const globalForAnthropic = globalThis as unknown as { anthropic: Anthropic | undefined }

export const anthropic = globalForAnthropic.anthropic ?? new Anthropic({
  apiKey: process.env['ANTHROPIC_API_KEY'],
})

if (process.env['NODE_ENV'] !== 'production') {
  globalForAnthropic.anthropic = anthropic
}

// claude-sonnet-4-5 se retiro el 2026-11-30 (la API devuelve 404).
export const BOT_MODEL = 'claude-sonnet-5-5'

// Sonnet 5.5 piensa por defecto y eso consume max_tokens (que aca es corto).
// 'between_tools' es la forma de apagarlo en este modelo ('disabled' da 400).
// El SDK 0.37 no tiene este valor tipado, por eso el cast.
export const BOT_THINKING = { type: 'between_tools' } as unknown as Anthropic.ThinkingConfigParam

import type {
  users, leads, contacts, conversations, messages,
  pipelineStages, tags, leadTags, activityLog, attachments, botConfig,
  followUpTemplates, followUpConfig, whatsappConfig, whatsappTemplates,
} from '@/db/schema'

export type User = typeof users.$inferSelect
export type Lead = typeof leads.$inferSelect
export type Contact = typeof contacts.$inferSelect
export type Conversation = typeof conversations.$inferSelect
export type Message = typeof messages.$inferSelect
export type PipelineStage = typeof pipelineStages.$inferSelect
export type Tag = typeof tags.$inferSelect
export type ActivityLog = typeof activityLog.$inferSelect
export type Attachment = typeof attachments.$inferSelect
export type BotConfig = typeof botConfig.$inferSelect
export type FollowUpTemplate = typeof followUpTemplates.$inferSelect
export type FollowUpConfig = typeof followUpConfig.$inferSelect
export type WhatsappConfig = typeof whatsappConfig.$inferSelect
export type WhatsappTemplate = typeof whatsappTemplates.$inferSelect

export type TemplateParameter = {
  position: number
  source: 'contact.name' | 'contact.firstName' | 'lead.productInterest' | 'lead.notes' | 'custom'
  value?: string
}

// Fila de lead_tags con el tag anidado, como la devuelve GET /api/leads/[id]
// (tags: { with: { tag: true } } en Drizzle)
export type LeadTagRow = typeof leadTags.$inferSelect & { tag: Tag }

// Tipos compuestos para queries frecuentes
export type LeadWithContact = Lead & {
  contact: Contact
  stage: PipelineStage
  assignedUser: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  tags: Tag[]
  lastMessage: Pick<Message, 'body' | 'contentType' | 'sentAt' | 'direction'> | null
  unreadCount: number
  /** Total de la última propuesta enviada (lib/leads/monto.ts) */
  montoPropuesta?: number | null
  /** Solo en los cerrados: cuándo se ganó o se perdió */
  cierreAt?: Date | string | null
}

export type MessageWithAttachments = Message & {
  attachments: Attachment[]
  sender: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  /** Si salió de un envío masivo: nombre del envío (para la marca en el chat) */
  envioMasivo?: { id: string; nombre: string } | null
}

export type ConversationWithMessages = Conversation & {
  messages: MessageWithAttachments[]
}

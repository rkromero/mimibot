import { sql } from 'drizzle-orm'
import {
  pgTable, pgEnum, text, timestamp, boolean, integer,
  decimal, uuid, jsonb, primaryKey, index, uniqueIndex, doublePrecision, date, check,
} from 'drizzle-orm/pg-core'

// ─── Enums ────────────────────────────────────────────────────────────────────

export const userRoleEnum = pgEnum('user_role', ['admin', 'gerente', 'agent', 'vendedor', 'fabrica', 'repartidor', 'rtv', 'distribucion'])
export const leadSourceEnum = pgEnum('lead_source', ['whatsapp', 'landing', 'manual'])
export const messageDirectionEnum = pgEnum('message_direction', ['inbound', 'outbound'])
export const senderTypeEnum = pgEnum('sender_type', ['contact', 'bot', 'agent', 'system'])
export const estadoEnvioMasivoEnum = pgEnum('estado_envio_masivo', ['programado', 'enviando', 'completado', 'cancelado'])
export const estadoDestinatarioEnvioEnum = pgEnum('estado_destinatario_envio', ['pendiente', 'enviado', 'fallido', 'omitido', 'cancelado'])
export const contentTypeEnum = pgEnum('content_type', [
  'text', 'image', 'audio', 'video', 'document', 'template', 'internal_note',
])
export const activityActionEnum = pgEnum('activity_action', [
  'stage_changed', 'assigned', 'unassigned', 'note_added',
  'bot_handoff', 'bot_enabled', 'bot_disabled',
  'lead_created', 'tag_added', 'tag_removed',
  'follow_up_scheduled', 'follow_up_sent', 'follow_up_cancelled',
  'muestra_creada', 'propuesta_enviada', 'propuesta_eliminada',
])
export const followUpStatusEnum = pgEnum('follow_up_status', ['pending', 'sent', 'cancelled', 'failed'])
export const followUpScenarioEnum = pgEnum('follow_up_scenario', ['no_response', 'stalling', 'manual'])
export const assignmentRuleEnum = pgEnum('assignment_rule', ['fixed', 'random', 'weighted', 'round_robin'])

// ─── Auth.js (tablas requeridas por el adapter de Drizzle) ────────────────────

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name'),
  email: text('email').notNull().unique(),
  emailVerified: timestamp('email_verified', { mode: 'date' }),
  image: text('image'),
  passwordHash: text('password_hash'),
  role: userRoleEnum('role').notNull().default('agent'),
  isOnline: boolean('is_online').notNull().default(false),
  lastSeenAt: timestamp('last_seen_at', { mode: 'date' }),
  avatarColor: text('avatar_color').notNull().default('#1d4ed8'),
  isActive: boolean('is_active').notNull().default(true),
  totpSecret: text('totp_secret'),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// Columnas con los nombres exactos que espera el adapter de Auth.js v5
export const accounts = pgTable('accounts', {
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  provider: text('provider').notNull(),
  providerAccountId: text('providerAccountId').notNull(),
  refresh_token: text('refresh_token'),
  access_token: text('access_token'),
  expires_at: integer('expires_at'),
  token_type: text('token_type'),
  scope: text('scope'),
  id_token: text('id_token'),
  session_state: text('session_state'),
}, (t) => [
  primaryKey({ columns: [t.provider, t.providerAccountId] }),
])

// sessionToken debe ser primaryKey para el adapter de Auth.js
export const sessions = pgTable('sessions', {
  sessionToken: text('sessionToken').primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expires: timestamp('expires', { mode: 'date' }).notNull(),
})

export const verificationTokens = pgTable('verification_tokens', {
  identifier: text('identifier').notNull(),
  token: text('token').notNull(),
  expires: timestamp('expires', { mode: 'date' }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.identifier, t.token] }),
])

// ─── Pipeline ─────────────────────────────────────────────────────────────────

export const pipelineStages = pgTable('pipeline_stages', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  position: integer('position').notNull(),
  color: text('color').notNull().default('#6b7280'),
  isTerminal: boolean('is_terminal').notNull().default(false),
  isWon: boolean('is_won').notNull().default(false),
  isDeletable: boolean('is_deletable').notNull().default(true),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('pipeline_stages_position_idx').on(t.position),
])

// ─── Contactos ────────────────────────────────────────────────────────────────

export const contacts = pgTable('contacts', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  phone: text('phone'),    // E.164, nullable (landing sin teléfono)
  email: text('email'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('contacts_phone_idx').on(t.phone),
])

// ─── Leads ────────────────────────────────────────────────────────────────────

export const leads = pgTable('leads', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  stageId: uuid('stage_id').notNull().references(() => pipelineStages.id),
  assignedTo: uuid('assigned_to').references(() => users.id),
  source: leadSourceEnum('source').notNull().default('manual'),
  budget: decimal('budget', { precision: 12, scale: 2 }),
  productInterest: text('product_interest'),
  notes: text('notes'),
  // Empresa / marca del lead (razón social o nombre de fantasía): la mandan
  // las landings, la pregunta el bot si falta y se copia al cliente al
  // convertir. Antes vivía en customFields.empresa (migración 0078).
  empresa: text('empresa'),
  // Dirección y documento del lead (para envío de muestras); se copian a la
  // ficha del cliente al enviar la muestra o al convertir (ver
  // lib/clientes/conversion.ts). cuit = CUIT o DNI, mismo campo que clientes.cuit.
  direccion: text('direccion'),
  localidad: text('localidad'),
  provincia: text('provincia'),
  codigoPostal: text('codigo_postal'),
  cuit: text('cuit'),
  customFields: jsonb('custom_fields').notNull().default('{}'),
  botEnabled: boolean('bot_enabled').notNull().default(true),
  botQualified: boolean('bot_qualified').notNull().default(false),
  botTurnCount: integer('bot_turn_count').notNull().default(0),
  isOpen: boolean('is_open').notNull().default(true),
  lastContactedAt: timestamp('last_contacted_at', { mode: 'date' }),
  nextFollowUpAt: timestamp('next_follow_up_at', { mode: 'date' }),
  followUpCount: integer('follow_up_count').notNull().default(0),
  followUpStatus: followUpStatusEnum('follow_up_status'),
  followUpReason: text('follow_up_reason'),
  wonAt: timestamp('won_at', { mode: 'date' }),
  /** Score del bot al derivar (0-14) y grado A/B/C, para priorizar */
  botScore: integer('bot_score'),
  botGrado: text('bot_grado'),
  /** Cierre como perdido: cuándo y por qué (código de lib/leads/motivos-perdida) */
  perdidoAt: timestamp('perdido_at', { mode: 'date' }),
  motivoPerdida: text('motivo_perdida'),
  motivoPerdidaDetalle: text('motivo_perdida_detalle'),
  // Fecha en que se entregó la muestra CDA (pedido tipo 'muestra' → entregado).
  // Se muestra en la card del kanban; también marca que ya se procesó el paso
  // a "Muestra enviada" (idempotencia).
  muestraEntregadaAt: timestamp('muestra_entregada_at', { mode: 'date', withTimezone: true }),
  // Cuándo se le avisó al cliente por WhatsApp que salió la muestra (plantilla
  // con la foto de la guía). null con muestraEntregadaAt = aviso pendiente.
  // Ver lib/leads/muestra-despachada.ts.
  muestraAvisadaAt: timestamp('muestra_avisada_at', { mode: 'date', withTimezone: true }),
  // Respuesta del bot pendiente: momento a partir del cual debe contestar
  // (espera configurable tras el último mensaje). Red de seguridad del timer
  // en memoria: si el server se reinicia, el scheduler la retoma.
  botResponderDesde: timestamp('bot_responder_desde', { mode: 'date', withTimezone: true }),
  // Bubble "Nuevo" del kanban: null = el lead entró y todavía nadie abrió su
  // tarjeta; se marca al abrir el panel (GET /api/leads/[id])
  vistoAt: timestamp('visto_at', { mode: 'date' }),
  // Recordatorio de llamada (uno por lead): día calendario AR en que hay que
  // volver a hablarle, nota corta y quién lo puso. Ver lib/leads/recordatorio.ts.
  recordatorioAt: date('recordatorio_at', { mode: 'string' }),
  recordatorioNota: text('recordatorio_nota'),
  recordatorioPor: uuid('recordatorio_por').references(() => users.id),
  // Botón "Último seguimiento": cuándo se mandó la plantilla. El cierre pendiente
  // vive en nextFollowUpAt / followUpReason = 'ultimo_seguimiento'.
  ultimoSeguimientoAt: timestamp('ultimo_seguimiento_at', { mode: 'date', withTimezone: true }),
  // Plantilla de apertura automática: cuándo se mandó (una sola vez por lead).
  aperturaEnviadaAt: timestamp('apertura_enviada_at', { mode: 'date', withTimezone: true }),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('leads_bot_responder_desde_idx').on(t.botResponderDesde),
  index('leads_recordatorio_idx').on(t.recordatorioAt).where(sql`${t.recordatorioAt} IS NOT NULL`),
  index('leads_stage_assigned_idx').on(t.stageId, t.assignedTo),
  index('leads_assigned_to_idx').on(t.assignedTo),
  index('leads_contact_idx').on(t.contactId),
  index('leads_open_stage_idx').on(t.isOpen, t.stageId),
  index('leads_follow_up_idx').on(t.nextFollowUpAt, t.followUpStatus),
  index('leads_won_at_idx').on(t.wonAt),
])

// ─── Tags ─────────────────────────────────────────────────────────────────────

export const tags = pgTable('tags', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  color: text('color').notNull().default('#6b7280'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
})

export const leadTags = pgTable('lead_tags', {
  leadId: uuid('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.leadId, t.tagId] }),
  index('lead_tags_tag_idx').on(t.tagId),
])

// ─── Respuestas rápidas del chat ──────────────────────────────────────────────
// Mensajes predefinidos, compartidos por todo el equipo. Se invocan desde el
// cuadro de texto escribiendo "/" + atajo, o desde el panel al lado del chat.

export const respuestasRapidas = pgTable('respuestas_rapidas', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Comando para invocarla, sin la barra: "/hola" se guarda como "hola" */
  atajo: text('atajo').notNull().unique(),
  titulo: text('titulo').notNull(),
  /** Texto del mensaje; admite {nombre} y {producto} */
  body: text('body').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Conversaciones (pertenece a un lead o a un cliente) ──────────────────────

export const conversations = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  leadId: uuid('lead_id').references(() => leads.id),
  clienteId: uuid('cliente_id').references(() => clientes.id),
  waPhoneNumberId: text('wa_phone_number_id'),
  waContactPhone: text('wa_contact_phone'),
  lastMessageAt: timestamp('last_message_at', { mode: 'date' }),
  unreadCount: integer('unread_count').notNull().default(0),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('conversations_last_message_idx').on(t.lastMessageAt),
  index('conversations_cliente_id_idx').on(t.clienteId),
  uniqueIndex('conversations_lead_id_unique_idx').on(t.leadId).where(sql`${t.leadId} IS NOT NULL`),
  uniqueIndex('conversations_cliente_id_unique_idx').on(t.clienteId).where(sql`${t.clienteId} IS NOT NULL`),
])

// ─── Mensajes ─────────────────────────────────────────────────────────────────

export const messages = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id),
  waMessageId: text('wa_message_id'),
  direction: messageDirectionEnum('direction').notNull(),
  senderType: senderTypeEnum('sender_type').notNull(),
  senderId: uuid('sender_id').references(() => users.id),
  contentType: contentTypeEnum('content_type').notNull().default('text'),
  body: text('body'),
  isRead: boolean('is_read').notNull().default(false),
  sentAt: timestamp('sent_at', { mode: 'date' }).notNull(),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  /** Estado de entrega según el webhook de Meta: sent | delivered | read | failed (solo salientes) */
  waStatus: text('wa_status'),
  waStatusAt: timestamp('wa_status_at', { mode: 'date' }),
  /** Motivo cuando waStatus = failed */
  waError: text('wa_error'),
  /** Si salió de un envío masivo de plantillas (Operación → Envíos masivos) */
  envioMasivoId: uuid('envio_masivo_id'),
  /** wamid del mensaje citado (respuesta a un mensaje puntual), entrante o saliente */
  waContextId: text('wa_context_id'),
}, (t) => [
  index('messages_conv_sent_idx').on(t.conversationId, t.sentAt),
  uniqueIndex('messages_wa_message_idx').on(t.waMessageId),
  index('messages_unread_idx').on(t.conversationId, t.isRead),
])

// ─── Adjuntos ─────────────────────────────────────────────────────────────────

export const attachments = pgTable('attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  messageId: uuid('message_id').notNull().references(() => messages.id),
  waMediaId: text('wa_media_id'),
  r2Key: text('r2_key').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size'),
  originalFilename: text('original_filename'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('attachments_message_idx').on(t.messageId),
])

// ─── Follow-up templates ──────────────────────────────────────────────────────

export const followUpTemplates = pgTable('follow_up_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  templateName: text('template_name').notNull(),
  language: text('language').notNull().default('es'),
  scenario: followUpScenarioEnum('scenario').notNull().default('no_response'),
  bodyPreview: text('body_preview').notNull().default(''),
  parameters: jsonb('parameters').notNull().default('[]'),
  isActive: boolean('is_active').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Configuración de seguimiento (singleton) ─────────────────────────────────

export const followUpConfig = pgTable('follow_up_config', {
  id: integer('id').primaryKey().default(1),
  isEnabled: boolean('is_enabled').notNull().default(true),
  noResponseHours: integer('no_response_hours').notNull().default(24),
  stallingDelayMinutes: integer('stalling_delay_minutes').notNull().default(60),
  maxFollowUps: integer('max_follow_ups').notNull().default(3),
  retryHours: jsonb('retry_hours').notNull().default('[1, 22, 72]'),
  stallingPhrases: text('stalling_phrases').array().notNull().default([]),
  /** Seguimiento automático después de enviar una propuesta */
  propuestaEnabled: boolean('propuesta_enabled').notNull().default(true),
  /** Horas después del último mensaje del cliente (dentro de la ventana de 24 hs) */
  propuestaHoras: integer('propuesta_horas').notNull().default(23),
  /** Texto libre con {{1}} = nombre del cliente y {{2}} = vendedor; null = el default del sistema */
  propuestaMensaje: text('propuesta_mensaje'),
  /** Plantilla aprobada de respaldo si la ventana está cerrada al momento de enviar */
  propuestaTemplateName: text('propuesta_template_name'),
  propuestaTemplateLang: text('propuesta_template_lang'),
  /** Seguimiento de leads en Nuevo que dejan de responder al bot (indagación) */
  indagacionEnabled: boolean('indagacion_enabled').notNull().default(true),
  /** Horas sin respuesta hasta el primer seguimiento (el bot retoma la pregunta pendiente) */
  indagacionHoras: integer('indagacion_horas').notNull().default(2),
  /** Horas desde el último mensaje de la persona hasta el mensaje final (dentro de la ventana de 24 hs) */
  indagacionFinalHoras: integer('indagacion_final_horas').notNull().default(23),
  /** Horas después del mensaje final sin respuesta para pasar a Perdido */
  indagacionCierreHoras: integer('indagacion_cierre_horas').notNull().default(24),
  /** Horario permitido para enviar seguimientos (hora Argentina): desde inclusive, hasta exclusive */
  horarioDesde: integer('horario_desde').notNull().default(8),
  horarioHasta: integer('horario_hasta').notNull().default(22),
  /** Textos; null = default del sistema. {{1}} nombre, {{2}} producto de interés */
  indagacionMensajeFinal: text('indagacion_mensaje_final'),
  indagacionMensajeRetomar: text('indagacion_mensaje_retomar'),
  /** Botón "Último seguimiento": plantilla aprobada que se manda (null = 'ultimo_seguimiento', 'es') */
  ultimoSeguimientoTemplateName: text('ultimo_seguimiento_template_name'),
  ultimoSeguimientoTemplateLang: text('ultimo_seguimiento_template_lang'),
  /** Horas sin respuesta, contadas dentro del horario permitido, para pasar a Perdido */
  ultimoSeguimientoHoras: integer('ultimo_seguimiento_horas').notNull().default(10),
  /** Frases de respuestas automáticas de negocios que no cuentan como respuesta (además de las del sistema) */
  respuestasAutomaticasFrases: text('respuestas_automaticas_frases').array().notNull().default([]),
  /**
   * Seguimiento después de la muestra: N días después de entregada, si la
   * persona no escribió, sale la plantilla "¿qué te pareció?" y el bot sigue
   * la charla hacia el primer pedido (ver programarSeguimientoMuestra).
   */
  muestraSeguimientoEnabled: boolean('muestra_seguimiento_enabled').notNull().default(true),
  muestraSeguimientoDias: integer('muestra_seguimiento_dias').notNull().default(4),
  muestraSeguimientoTemplateName: text('muestra_seguimiento_template_name'),
  muestraSeguimientoTemplateLang: text('muestra_seguimiento_template_lang'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Configuración del bot (singleton) ────────────────────────────────────────

export const botConfig = pgTable('bot_config', {
  id: integer('id').primaryKey().default(1),
  systemPrompt: text('system_prompt').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  qualificationQuestions: jsonb('qualification_questions').notNull().default('[]'),
  maxTurns: integer('max_turns').notNull().default(6),
  handoffPhrases: text('handoff_phrases').array().notNull().default([]),
  /**
   * Segundos que el bot espera después del último mensaje del contacto antes
   * de responder: si la persona manda varios mensajes seguidos, se juntan y
   * el bot contesta una sola vez al conjunto.
   */
  esperaRespuestaSegundos: integer('espera_respuesta_segundos').notNull().default(15),
  /**
   * Precio orientativo que el bot puede dar cuando preguntan (ej. "desde $X
   * por alfajor en 300 u film cristal, + IVA"). null = el bot no da precios.
   */
  precioReferencia: text('precio_referencia'),
  /** Productos que la planta NO hace (triples, sin TACC...): el bot los deriva a lista de espera. */
  productosExcluidos: text('productos_excluidos').array().notNull().default([]),
  /** Cuándo llega la propuesta por escrito. Reemplaza cualquier "72 hs hábiles" del prompt. */
  plazoPropuesta: text('plazo_propuesta').notNull().default('hoy mismo en horario hábil'),
  /** Al calificar, crear la propuesta en borrador con cantidad / gramaje / packaging del [RESUMEN]. */
  propuestaAutomatica: boolean('propuesta_automatica').notNull().default(true),
  /** Gramaje que se cotiza cuando la persona no lo especificó. */
  gramajeDefault: integer('gramaje_default').notNull().default(60),
  /**
   * Después de enviar la propuesta el bot sigue la charla (dudas, muestra,
   * primer pedido) en vez de apagarse y avisar al vendedor.
   * Ver lib/claude/bot-post-propuesta.ts.
   */
  postPropuestaEnabled: boolean('post_propuesta_enabled').notNull().default(true),
  /** Prompt del modo post-propuesta; null = el default del código. */
  postPropuestaPrompt: text('post_propuesta_prompt'),
  /** Turnos del bot después de la propuesta antes de pasarle la charla al vendedor. */
  postPropuestaMaxTurns: integer('post_propuesta_max_turns').notNull().default(12),
  /** Conocimiento libre (vida útil, conservación, ingredientes, mínimos...) para responder dudas. */
  conocimientoBot: text('conocimiento_bot'),
  /** Dirección y horario para retirar la muestra en fábrica. */
  retiroFabricaInfo: text('retiro_fabrica_info'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Galería de medios del bot ───────────────────────────────────────────────
// Fotos / videos en R2 (producto terminado, flow pack cristal, bobina impresa,
// planta) que el bot manda cuando la persona pide ver el producto.

export const categoriaBotMediaEnum = pgEnum('categoria_bot_media', [
  'producto_terminado', 'flow_pack_cristal', 'bobina_impresa', 'planta',
])

export const botMedia = pgTable('bot_media', {
  id: uuid('id').defaultRandom().primaryKey(),
  categoria: categoriaBotMediaEnum('categoria').notNull(),
  titulo: text('titulo').notNull(),
  /** Qué se ve, para que el bot elija el medio más relevante */
  descripcion: text('descripcion'),
  r2Key: text('r2_key').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size'),
  orden: integer('orden').notNull().default(0),
  activo: boolean('activo').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('bot_media_categoria_idx').on(t.categoria, t.activo),
])

// ─── CRM: Enums ───────────────────────────────────────────────────────────────

export const origenClienteEnum = pgEnum('origen_cliente', ['manual', 'convertido_de_lead'])
export const estadoPedidoEnum = pgEnum('estado_pedido', ['pendiente', 'pendiente_aprobacion', 'confirmado', 'listo_para_repartir', 'en_reparto', 'entregado', 'cancelado'])
export const estadoPagoPedidoEnum = pgEnum('estado_pago_pedido', ['impago', 'parcial', 'pagado'])
export const tipoMovimientoCCEnum = pgEnum('tipo_movimiento_cc', ['debito', 'credito'])
export const actividadTipoEnum = pgEnum('actividad_tipo', ['visita', 'llamada', 'email', 'nota', 'tarea'])
export const actividadEstadoEnum = pgEnum('actividad_estado', ['pendiente', 'completada', 'cancelada'])
export const resultadoVisitaEnum = pgEnum('resultado_visita', ['compro', 'no_compro', 'no_estaba', 'reprogramar'])
export const tipoDocumentoEnum = pgEnum('tipo_documento', ['remito', 'proforma', 'propuesta'])
export const estadoActividadEnum = pgEnum('estado_actividad', ['activo', 'inactivo', 'perdido'])
export const unidadVentaEnum = pgEnum('unidad_venta', ['unidad', 'caja_12', 'caja_24', 'display'])
export const tipoStockMovementEnum = pgEnum('tipo_stock_movement', ['entrada', 'salida', 'ajuste', 'reserva', 'cancelacion_reserva'])
export const metodoEntregaEnum = pgEnum('metodo_entrega', ['retiro_fabrica', 'expreso'])
export const metodoPagoEnum = pgEnum('metodo_pago', ['efectivo', 'transferencia', 'mercadopago'])
// 'muestra' = muestra CDA cargada desde el botón del lead (precio simbólico,
// pago automático). Al entregarse, el lead pasa a "Muestra enviada".
export const tipoPedidoEnum = pgEnum('tipo_pedido', ['venta', 'muestra'])

// ─── Territorios ──────────────────────────────────────────────────────────────

export const territorios = pgTable('territorios', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull().unique(),
  descripcion: text('descripcion'),
  activo: boolean('activo').notNull().default(true),
  esLegacy: boolean('es_legacy').notNull().default(false),
  creadoPor: uuid('creado_por').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('territorios_activo_idx').on(t.activo),
])

export const territorioAgente = pgTable('territorio_agente', {
  id: uuid('id').defaultRandom().primaryKey(),
  territorioId: uuid('territorio_id').notNull().references(() => territorios.id),
  agenteId: uuid('agente_id').notNull().references(() => users.id),
  fechaAsignacion: timestamp('fecha_asignacion', { mode: 'date' }).notNull().defaultNow(),
  fechaDesasignacion: timestamp('fecha_desasignacion', { mode: 'date' }),
}, (t) => [
  index('territorio_agente_territorio_idx').on(t.territorioId),
  index('territorio_agente_agente_idx').on(t.agenteId),
])

export const territorioGerente = pgTable('territorio_gerente', {
  territorioId: uuid('territorio_id').notNull().references(() => territorios.id),
  gerenteId: uuid('gerente_id').notNull().references(() => users.id),
  fechaAsignacion: timestamp('fecha_asignacion', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.territorioId, t.gerenteId] }),
  index('territorio_gerente_gerente_idx').on(t.gerenteId),
])

export const historialTeritorioCliente = pgTable('historial_territorio_cliente', {
  id: uuid('id').defaultRandom().primaryKey(),
  clienteId: uuid('cliente_id').notNull().references(() => clientes.id),
  territorioAnteriorId: uuid('territorio_anterior_id').references(() => territorios.id),
  territorioNuevoId: uuid('territorio_nuevo_id').references(() => territorios.id),
  fecha: timestamp('fecha', { mode: 'date' }).notNull().defaultNow(),
  cambiadoPor: uuid('cambiado_por').notNull().references(() => users.id),
}, (t) => [
  index('historial_territorio_cliente_idx').on(t.clienteId),
  index('historial_territorio_fecha_idx').on(t.fecha),
])

// ─── CRM: Clientes ────────────────────────────────────────────────────────────

export const clientes = pgTable('clientes', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  apellido: text('apellido').notNull(),
  /** Empresa / marca (razón social o nombre de fantasía); ver lib/clientes/nombre.ts */
  empresa: text('empresa'),
  email: text('email'),
  telefono: text('telefono'),
  direccion: text('direccion'),
  cuit: text('cuit'),
  origen: origenClienteEnum('origen').notNull().default('manual'),
  leadId: uuid('lead_id').references(() => leads.id),
  territorioId: uuid('territorio_id').references(() => territorios.id),
  asignadoA: uuid('asignado_a').references(() => users.id),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  fechaConversionANuevo: timestamp('fecha_conversion_a_nuevo', { mode: 'date' }),
  estadoActividad: estadoActividadEnum('estado_actividad'),
  vendedorConversionId: uuid('vendedor_conversion_id').references(() => users.id),
  localidad: text('localidad'),
  provincia: text('provincia'),
  codigoPostal: text('codigo_postal'),
  barrio: text('barrio'),
  expresoNombre: text('expreso_nombre'),
  expresoDireccion: text('expreso_direccion'),
  /** Envase del último pedido ('cristal' | 'negro'): se propone en el próximo */
  envase: text('envase'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  geocodedAt: timestamp('geocoded_at', { mode: 'date' }),
  geocodeStatus: text('geocode_status'),
  /** El aviso "le toca volver a pedir" no aparece hasta este día (ver lib/clientes/recompra.ts) */
  recompraPospuestaHasta: date('recompra_pospuesta_hasta'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('clientes_territorio_idx').on(t.territorioId),
  index('clientes_asignado_idx').on(t.asignadoA),
  index('clientes_email_idx').on(t.email),
  // Además existe clientes_cuit_unique_idx (único parcial: cuit IS NOT NULL AND
  // deleted_at IS NULL), creado condicionalmente en la migración 0048 según no
  // haya duplicados — fuera del schema para que drizzle-kit no lo regenere.
  index('clientes_cuit_idx').on(t.cuit),
  index('clientes_lead_idx').on(t.leadId),
  index('clientes_estado_actividad_idx').on(t.estadoActividad),
  index('clientes_conversion_idx').on(t.fechaConversionANuevo),
])

// ─── CRM: Marcas ──────────────────────────────────────────────────────────────

export const marcas = pgTable('marcas', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  slug: text('slug').notNull(),
  activo: boolean('activo').notNull().default(true),
  esDefault: boolean('es_default').notNull().default(false),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('marcas_slug_idx').on(t.slug),
])

// Qué marcas puede VER y CARGAR PEDIDOS cada usuario de ventas (M:N)
export const usuarioMarcas = pgTable('usuario_marcas', {
  usuarioId: uuid('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  marcaId: uuid('marca_id').notNull().references(() => marcas.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.usuarioId, t.marcaId] }),
  index('usuario_marcas_usuario_idx').on(t.usuarioId),
  index('usuario_marcas_marca_idx').on(t.marcaId),
])

// ─── CRM: Productos ───────────────────────────────────────────────────────────

export const productos = pgTable('productos', {
  id: uuid('id').defaultRandom().primaryKey(),
  sku: text('sku'),
  nombre: text('nombre').notNull(),
  descripcion: text('descripcion'),
  precio: decimal('precio', { precision: 12, scale: 2 }).notNull(),
  costo: decimal('costo', { precision: 12, scale: 2 }),
  // Enlace a receta (FASE 1D): con receta, el costo se calcula desde
  // lib/costos (costo manual bloqueado); costoCalculado/costoActualizadoAt
  // persisten el último recálculo. margenPct pisa al margen de la receta.
  recetaId: uuid('receta_id').references(() => recetas.id),
  margenPct: decimal('margen_pct', { precision: 5, scale: 2 }),
  costoCalculado: decimal('costo_calculado', { precision: 12, scale: 2 }),
  costoActualizadoAt: timestamp('costo_actualizado_at', { mode: 'date' }),
  categoria: text('categoria'),
  imagenUrl: text('imagen_url'),
  unidadVenta: unidadVentaEnum('unidad_venta').notNull().default('unidad'),
  pesoG: integer('peso_g'),
  ivaPct: decimal('iva_pct', { precision: 5, scale: 2 }).notNull().default('21.00'),
  stockMinimo: integer('stock_minimo').notNull().default(0),
  activo: boolean('activo').notNull().default(true),
  marcaId: uuid('marca_id').notNull().references(() => marcas.id),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('productos_activo_idx').on(t.activo),
  uniqueIndex('productos_sku_idx').on(t.sku),
  index('productos_marca_idx').on(t.marcaId),
  index('productos_receta_idx').on(t.recetaId),
])

// ─── CRM: Pedidos ─────────────────────────────────────────────────────────────

export const pedidos = pgTable('pedidos', {
  id: uuid('id').defaultRandom().primaryKey(),
  clienteId: uuid('cliente_id').notNull().references(() => clientes.id),
  vendedorId: uuid('vendedor_id').notNull().references(() => users.id),
  creadoPor: uuid('creado_por').references(() => users.id),
  territorioIdImputado: uuid('territorio_id_imputado').references(() => territorios.id),
  fecha: timestamp('fecha', { mode: 'date' }).notNull().defaultNow(),
  estado: estadoPedidoEnum('estado').notNull().default('pendiente'),
  total: decimal('total', { precision: 12, scale: 2 }).notNull().default('0'),
  descuento: decimal('descuento', { precision: 5, scale: 2 }).notNull().default('0'),
  // Costo de envío ingresado por el agente al cargar el pedido. Se suma al total
  // y se muestra como concepto "Envío" en la proforma.
  costoEnvio: decimal('costo_envio', { precision: 12, scale: 2 }).notNull().default('0'),
  montoPagado: decimal('monto_pagado', { precision: 12, scale: 2 }).notNull().default('0'),
  saldoPendiente: decimal('saldo_pendiente', { precision: 12, scale: 2 }).notNull().default('0'),
  estadoPago: estadoPagoPedidoEnum('estado_pago').notNull().default('impago'),
  observaciones: text('observaciones'),
  metodoEntrega: metodoEntregaEnum('metodo_entrega'),
  expresoNombre: text('expreso_nombre'),
  expresoDireccion: text('expreso_direccion'),
  /** Envase con el que se arma el pedido ('cristal' | 'negro'); null en pedidos viejos */
  envase: text('envase'),
  /** Solo muestras cargadas desde el lead: si la muestra va con maicena.
   *  null = no se preguntó (pedidos de venta, muestras viejas o del bot) */
  incluyeMaicena: boolean('incluye_maicena'),
  entregadoAt: timestamp('entregado_at', { mode: 'date', withTimezone: true }),
  entregadoPor: uuid('entregado_por').references(() => users.id),
  firmaUrl: text('firma_url'),
  remitoFotoUrl: text('remito_foto_url'),
  entregaLat: doublePrecision('entrega_lat'),
  entregaLng: doublePrecision('entrega_lng'),
  entregaPrecisionM: doublePrecision('entrega_precision_m'),
  pagoCobradoPor: uuid('pago_cobrado_por').references(() => users.id),
  pagoCobradoAt: timestamp('pago_cobrado_at', { mode: 'date', withTimezone: true }),
  mpPreferenceId: text('mp_preference_id'),
  mpPaymentId: text('mp_payment_id'),
  esReparto: boolean('es_reparto').notNull().default(false),
  // Tipo de pedido (ver tipoPedidoEnum). Las muestras se disparan desde el lead.
  tipo: tipoPedidoEnum('tipo').notNull().default('venta'),
  // Lead que originó la muestra (solo tipo = 'muestra'); al entregarse el
  // pedido, ese lead pasa a la etapa "Muestra enviada" (lib/leads/muestra-enviada.ts)
  leadId: uuid('lead_id').references(() => leads.id),
  repartidorId: uuid('repartidor_id').references(() => users.id),
  aceptadoAt: timestamp('aceptado_at', { mode: 'date' }),
  comprobantePagoUrl: text('comprobante_pago_url'),
  ordenRuta: integer('orden_ruta'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('pedidos_cliente_idx').on(t.clienteId),
  index('pedidos_vendedor_idx').on(t.vendedorId),
  index('pedidos_estado_pago_idx').on(t.clienteId, t.estadoPago),
  index('pedidos_fecha_idx').on(t.fecha),
  index('pedidos_territorio_imputado_idx').on(t.territorioIdImputado),
  // Performance indexes added in migration 0027
  index('pedidos_estado_idx').on(t.estado),
  index('pedidos_entregado_por_idx').on(t.entregadoPor),
  index('pedidos_lead_idx').on(t.leadId),
])

export const pedidoItems = pgTable('pedido_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  pedidoId: uuid('pedido_id').notNull().references(() => pedidos.id, { onDelete: 'cascade' }),
  productoId: uuid('producto_id').notNull().references(() => productos.id),
  cantidad: integer('cantidad').notNull(),
  precioUnitario: decimal('precio_unitario', { precision: 12, scale: 2 }).notNull(),
  subtotal: decimal('subtotal', { precision: 12, scale: 2 }).notNull(),
}, (t) => [
  index('pedido_items_pedido_idx').on(t.pedidoId),
])

// ─── Stock movements ──────────────────────────────────────────────────────────

export const stockMovements = pgTable('stock_movements', {
  id: uuid('id').defaultRandom().primaryKey(),
  productoId: uuid('producto_id').notNull().references(() => productos.id),
  tipo: tipoStockMovementEnum('tipo').notNull(),
  cantidad: integer('cantidad').notNull(),
  saldoResultante: integer('saldo_resultante').notNull(),
  pedidoId: uuid('pedido_id').references(() => pedidos.id),
  referencia: text('referencia'),
  notas: text('notas'),
  registradoPor: uuid('registrado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('stock_movements_producto_idx').on(t.productoId, t.createdAt),
  index('stock_movements_pedido_idx').on(t.pedidoId),
])

// ─── CRM: Cuenta Corriente ────────────────────────────────────────────────────

export const movimientosCC = pgTable('movimientos_cc', {
  id: uuid('id').defaultRandom().primaryKey(),
  clienteId: uuid('cliente_id').notNull().references(() => clientes.id),
  tipo: tipoMovimientoCCEnum('tipo').notNull(),
  monto: decimal('monto', { precision: 12, scale: 2 }).notNull(),
  pedidoId: uuid('pedido_id').references(() => pedidos.id),
  fecha: timestamp('fecha', { mode: 'date' }).notNull().defaultNow(),
  descripcion: text('descripcion'),
  metodoPago: metodoPagoEnum('metodo_pago'),
  registradoPor: uuid('registrado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('movimientos_cc_cliente_idx').on(t.clienteId, t.fecha),
  index('movimientos_cc_pedido_idx').on(t.pedidoId),
])

export const aplicacionesPago = pgTable('aplicaciones_pago', {
  id: uuid('id').defaultRandom().primaryKey(),
  movimientoCreditoId: uuid('movimiento_credito_id').notNull().references(() => movimientosCC.id),
  pedidoId: uuid('pedido_id').notNull().references(() => pedidos.id),
  montoAplicado: decimal('monto_aplicado', { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('aplicaciones_pago_credito_idx').on(t.movimientoCreditoId),
  index('aplicaciones_pago_pedido_idx').on(t.pedidoId),
])

// ─── CRM: Actividades de cliente ──────────────────────────────────────────────

export const actividadesCliente = pgTable('actividades_cliente', {
  id: uuid('id').defaultRandom().primaryKey(),
  clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  tipo: actividadTipoEnum('tipo').notNull().default('tarea'),
  titulo: text('titulo').notNull(),
  notas: text('notas'),
  estado: actividadEstadoEnum('estado').notNull().default('pendiente'),
  resultado: resultadoVisitaEnum('resultado'),
  fechaProgramada: timestamp('fecha_programada', { mode: 'date' }),
  fechaCompletada: timestamp('fecha_completada', { mode: 'date' }),
  lat: decimal('lat', { precision: 9, scale: 6 }),
  lng: decimal('lng', { precision: 9, scale: 6 }),
  geoPrecision: decimal('geo_precision', { precision: 7, scale: 2 }),
  asignadoA: uuid('asignado_a').references(() => users.id),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('actividades_cliente_cliente_idx').on(t.clienteId, t.estado),
  index('actividades_cliente_asignado_idx').on(t.asignadoA),
  index('actividades_cliente_fecha_idx').on(t.fechaProgramada),
])

// ─── CRM: Documentos (remitos / proformas) ────────────────────────────────────

export const documentCounters = pgTable('document_counters', {
  tipo: tipoDocumentoEnum('tipo').primaryKey(),
  lastNumber: integer('last_number').notNull().default(0),
})

export const documentosEmitidos = pgTable('documentos_emitidos', {
  id: uuid('id').defaultRandom().primaryKey(),
  tipo: tipoDocumentoEnum('tipo').notNull(),
  numero: integer('numero').notNull(),
  pedidoId: uuid('pedido_id').notNull().references(() => pedidos.id),
  emitidoPor: uuid('emitido_por').notNull().references(() => users.id),
  emitidoAt: timestamp('emitido_at', { mode: 'date' }).notNull().defaultNow(),
  /** Huella del contenido del pedido al emitir (lib/pdf/documento-vigente.ts). Null en emisiones viejas. */
  contenidoHash: text('contenido_hash'),
}, (t) => [
  uniqueIndex('documentos_emitidos_tipo_numero_idx').on(t.tipo, t.numero),
  index('documentos_emitidos_pedido_idx').on(t.pedidoId),
])

export const empresaConfig = pgTable('empresa_config', {
  id: integer('id').primaryKey().default(1),
  nombre: text('nombre').notNull().default(''),
  direccion: text('direccion'),
  localidad: text('localidad'),
  provincia: text('provincia'),
  telefono: text('telefono'),
  email: text('email'),
  cuit: text('cuit'),
  condicionIva: text('condicion_iva').default('Responsable Inscripto'),
  puntoVenta: text('punto_venta').default('0001'),
  depotLat: doublePrecision('depot_lat'),
  depotLng: doublePrecision('depot_lng'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Configuración de WhatsApp (singleton) ────────────────────────────────────

export const whatsappConfig = pgTable('whatsapp_config', {
  id: integer('id').primaryKey().default(1),
  phoneNumberId: text('phone_number_id').notNull().default(''),
  accessToken: text('access_token').notNull().default(''),
  appSecret: text('app_secret').notNull().default(''),
  verifyToken: text('verify_token').notNull().default(''),
  wabaId: text('waba_id').notNull().default(''),
  isConfigured: boolean('is_configured').notNull().default(false),
  aperturaTemplateName: text('apertura_template_name'),
  aperturaTemplateLang: text('apertura_template_lang'),
  /** Mandar la plantilla de apertura automáticamente a los leads nuevos de landing (ver lib/leads/apertura.ts) */
  aperturaAutoLeads: boolean('apertura_auto_leads').notNull().default(false),
  /** Nombre que va en la variable "vendedor" de la apertura cuando el lead no tiene vendedor */
  aperturaNombreDefault: text('apertura_nombre_default'),
  pedidoCreadoEnabled: boolean('pedido_creado_enabled').notNull().default(false),
  pedidoCreadoTemplateName: text('pedido_creado_template_name'),
  pedidoCreadoTemplateLang: text('pedido_creado_template_lang'),
  /** Plantilla (con encabezado de imagen) del aviso "salió tu muestra" — ver lib/leads/muestra-despachada.ts */
  muestraTemplateName: text('muestra_template_name'),
  muestraTemplateLang: text('muestra_template_lang'),
  /** Mandar el aviso solo, apenas fábrica marca entregada la muestra con la foto de la guía */
  muestraAuto: boolean('muestra_auto').notNull().default(false),
  /** Plantilla (con encabezado de imagen) para "Enviar comprobante" de entrega con la ventana de 24 hs cerrada — ver lib/pedidos/enviar-comprobante-whatsapp.ts */
  comprobanteTemplateName: text('comprobante_template_name'),
  comprobanteTemplateLang: text('comprobante_template_lang'),
  /** Plantilla (con encabezado de documento) para "Enviar proforma" con la ventana de 24 hs cerrada — ver lib/pedidos/enviar-documento-whatsapp.ts */
  proformaTemplateName: text('proforma_template_name'),
  proformaTemplateLang: text('proforma_template_lang'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Plantillas de WhatsApp ───────────────────────────────────────────────────

export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  metaTemplateId: text('meta_template_id'),
  name: text('name').notNull(),
  language: text('language').notNull(),
  category: text('category').notNull(),
  status: text('status').notNull().default('PENDING'),
  bodyText: text('body_text').notNull(),
  headerText: text('header_text'),
  /** Formato del encabezado según Meta: TEXT / IMAGE / DOCUMENT / VIDEO; null = sin encabezado */
  headerFormat: text('header_format'),
  footerText: text('footer_text'),
  buttons: jsonb('buttons').notNull().default('[]'),
  variables: jsonb('variables').notNull().default('[]'),
  rejectedReason: text('rejected_reason'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  syncedAt: timestamp('synced_at', { mode: 'date' }),
}, (t) => [
  uniqueIndex('whatsapp_templates_name_language_idx').on(t.name, t.language),
])

// ─── Log de actividad ─────────────────────────────────────────────────────────

export const activityLog = pgTable('activity_log', {
  id: uuid('id').defaultRandom().primaryKey(),
  leadId: uuid('lead_id').notNull().references(() => leads.id),
  userId: uuid('user_id').references(() => users.id),
  action: activityActionEnum('action').notNull(),
  metadata: jsonb('metadata').notNull().default('{}'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('activity_log_lead_created_idx').on(t.leadId, t.createdAt),
])

// ─── Notificaciones push (Web Push) ──────────────────────────────────────────

/** Un dispositivo/navegador suscripto a las notificaciones push del inbox. */
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('push_subscriptions_user_idx').on(t.userId),
])

// ─── Configuración global del negocio (singleton) ─────────────────────────────

export const businessConfig = pgTable('business_config', {
  id: integer('id').primaryKey().default(1),
  clienteNuevoMinPedidos: integer('cliente_nuevo_min_pedidos').notNull().default(3),
  clienteNuevoVentanaDias: integer('cliente_nuevo_ventana_dias').notNull().default(90),
  clienteNuevoMontoMinimo: decimal('cliente_nuevo_monto_minimo', { precision: 12, scale: 2 }),
  clienteActivoDias: integer('cliente_activo_dias').notNull().default(60),
  clienteInactivoDias: integer('cliente_inactivo_dias').notNull().default(90),
  clientePerdidoDias: integer('cliente_perdido_dias').notNull().default(180),
  clienteMorosoDias: integer('cliente_moroso_dias').notNull().default(30),
  alertaLeadHoras: integer('alerta_lead_horas').notNull().default(24),
  alertaMetaDia: integer('alerta_meta_dia').notNull().default(20),
  alertaMetaPct: decimal('alerta_meta_pct', { precision: 5, scale: 2 }).notNull().default('0.50'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Configuración de asignación de leads (singleton) ────────────────────────

export const assignmentConfig = pgTable('assignment_config', {
  id: integer('id').primaryKey().default(1),
  rule: assignmentRuleEnum('rule').notNull().default('round_robin'),
  fixedAgentId: uuid('fixed_agent_id').references(() => users.id),
  weights: jsonb('weights').notNull().default('[]'),
  roundRobinPointer: integer('round_robin_pointer').notNull().default(0),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// ─── Metas mensuales por vendedor ─────────────────────────────────────────────

export const metas = pgTable('metas', {
  id: uuid('id').defaultRandom().primaryKey(),
  vendedorId: uuid('vendedor_id').notNull().references(() => users.id),
  periodoAnio: integer('periodo_anio').notNull(),
  periodoMes: integer('periodo_mes').notNull(),
  clientesNuevosObjetivo: integer('clientes_nuevos_objetivo').notNull().default(0),
  pedidosObjetivo: integer('pedidos_objetivo').notNull().default(0),
  montoCobradoObjetivo: decimal('monto_cobrado_objetivo', { precision: 12, scale: 2 }).notNull().default('0'),
  conversionLeadsObjetivo: decimal('conversion_leads_objetivo', { precision: 5, scale: 2 }).notNull().default('0'),
  pctClientesConPedidoObjetivo: decimal('pct_clientes_con_pedido_objetivo', { precision: 5, scale: 2 }).notNull().default('0'),
  pctPedidosPagadosObjetivo: decimal('pct_pedidos_pagados_objetivo', { precision: 5, scale: 2 }).notNull().default('0'),
  pctCobranzaObjetivo: decimal('pct_cobranza_objetivo', { precision: 5, scale: 2 }).notNull().default('0'),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  fechaCreacion: timestamp('fecha_creacion', { mode: 'date' }).notNull().defaultNow(),
  fechaActualizacion: timestamp('fecha_actualizacion', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('metas_vendedor_periodo_idx').on(t.vendedorId, t.periodoAnio, t.periodoMes),
  index('metas_periodo_idx').on(t.periodoAnio, t.periodoMes),
  index('metas_vendedor_idx').on(t.vendedorId),
])

// ─── Rendición: validación de cierre de caja ──────────────────────────────────

export const rendicionValidaciones = pgTable('rendicion_validaciones', {
  id: uuid('id').defaultRandom().primaryKey(),
  repartidorId: uuid('repartidor_id').notNull().references(() => users.id),
  fecha: date('fecha').notNull(),
  efectivoEsperado: decimal('efectivo_esperado', { precision: 12, scale: 2 }).notNull(),
  efectivoRecibido: decimal('efectivo_recibido', { precision: 12, scale: 2 }).notNull(),
  diferencia: decimal('diferencia', { precision: 12, scale: 2 }).notNull(),
  validadoPor: uuid('validado_por').notNull().references(() => users.id),
  validadoAt: timestamp('validado_at', { mode: 'date' }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('rendicion_validaciones_repartidor_fecha_idx').on(t.repartidorId, t.fecha),
  index('rendicion_validaciones_fecha_idx').on(t.fecha),
])

// ─── Auditoría de correcciones de metas ───────────────────────────────────────

export const auditLogMetas = pgTable('audit_log_metas', {
  id: uuid('id').defaultRandom().primaryKey(),
  metaId: uuid('meta_id').notNull().references(() => metas.id),
  accion: text('accion').notNull(),
  motivo: text('motivo'),
  cambiadoPor: uuid('cambiado_por').notNull().references(() => users.id),
  oldValues: jsonb('old_values'),
  newValues: jsonb('new_values'),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('audit_log_metas_meta_idx').on(t.metaId),
])

// ─── Control: Gastos ──────────────────────────────────────────────────────────

// costo_directo: insumos que se convierten en producto (materia prima, packaging)
//   — es lo que después permite calcular margen bruto (CMV).
// gasto_operativo: estructura del negocio (sueldos, alquiler, servicios, etc.).
export const tipoCategoriaGastoEnum = pgEnum('tipo_categoria_gasto', ['costo_directo', 'gasto_operativo'])

export const gastoCategorias = pgTable('gasto_categorias', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  tipo: tipoCategoriaGastoEnum('tipo').notNull().default('gasto_operativo'),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('gasto_categorias_nombre_idx').on(t.nombre),
])

// Los proveedores se dan de baja con activo=false (no se borran) para que los
// gastos históricos conserven la referencia.
export const proveedores = pgTable('proveedores', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  cuit: text('cuit'),
  telefono: text('telefono'),
  email: text('email'),
  direccion: text('direccion'),
  notas: text('notas'),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('proveedores_nombre_idx').on(t.nombre),
])

// ─── Cotizador: insumos, recetas y parámetros ─────────────────────────────────

export const tipoInsumoEnum = pgEnum('tipo_insumo', ['galletita', 'dulce_de_leche', 'chocolate', 'bobina', 'caja', 'otro'])
export const unidadInsumoEnum = pgEnum('unidad_insumo', ['kg', 'unidad'])

// precio es por kg o por unidad según `unidad`
export const insumos = pgTable('insumos', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  tipo: tipoInsumoEnum('tipo').notNull(),
  unidad: unidadInsumoEnum('unidad').notNull(),
  precio: decimal('precio', { precision: 12, scale: 2 }).notNull(),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('insumos_nombre_idx').on(t.nombre),
  index('insumos_activo_idx').on(t.activo),
])

// Histórico de precios de insumos: cada cambio agrega una fila acá.
// insumos.precio se mantiene como el precio vigente denormalizado.
export const insumoPrecios = pgTable('insumo_precios', {
  id: uuid('id').defaultRandom().primaryKey(),
  insumoId: uuid('insumo_id').notNull().references(() => insumos.id, { onDelete: 'cascade' }),
  precio: decimal('precio', { precision: 12, scale: 2 }).notNull(),
  vigenteDesde: timestamp('vigente_desde', { mode: 'date' }).notNull().defaultNow(),
  registradoPor: uuid('registrado_por').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('insumo_precios_insumo_vigente_idx').on(t.insumoId, t.vigenteDesde.desc()),
])

// esCotizador marca las recetas del cotizador de propuestas; las demás son
// recetas de costeo, opcionalmente asignadas a un cliente (nunca ambas cosas:
// CHECK recetas_cotizador_sin_cliente_check). El gramaje ya no es UNIQUE
// global: lo reemplaza el índice único PARCIAL recetas_gramaje_cotizador_unique_idx
// (gramaje WHERE es_cotizador = true AND activo = true), creado con SQL crudo
// en la migración 0068 porque drizzle-kit no genera únicos parciales — mismo
// criterio que clientes_cuit_unique_idx (migración 0048).
export const recetas = pgTable('recetas', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  gramaje: integer('gramaje').notNull(),
  clienteId: uuid('cliente_id').references(() => clientes.id),
  esCotizador: boolean('es_cotizador').notNull().default(false),
  bobinaInsumoId: uuid('bobina_insumo_id').references(() => insumos.id),
  cajaInsumoId: uuid('caja_insumo_id').references(() => insumos.id),
  alfajoresPorCaja: integer('alfajores_por_caja'),
  margenPct: decimal('margen_pct', { precision: 5, scale: 2 }),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('recetas_cliente_idx').on(t.clienteId),
  index('recetas_es_cotizador_idx').on(t.esCotizador),
  check('recetas_cotizador_sin_cliente_check', sql`NOT (${t.esCotizador} AND ${t.clienteId} IS NOT NULL)`),
])

// Solo aplica a insumos con unidad 'kg' (los de unidad 'unidad' entran
// directo en la fórmula: bobina por alfajor, caja prorrateada)
export const recetaItems = pgTable('receta_items', {
  recetaId: uuid('receta_id').notNull().references(() => recetas.id, { onDelete: 'cascade' }),
  insumoId: uuid('insumo_id').notNull().references(() => insumos.id),
  gramos: decimal('gramos', { precision: 8, scale: 2 }).notNull(),
  // Cantidad en la unidad del insumo (costeo por receta). En FASE 1A espeja
  // gramos vía backfill; gramos sigue siendo la columna que consume el cotizador.
  cantidad: decimal('cantidad', { precision: 12, scale: 4 }),
}, (t) => [
  primaryKey({ columns: [t.recetaId, t.insumoId] }),
  index('receta_items_insumo_idx').on(t.insumoId),
])

// Parámetros del cotizador (singleton). Los pct se guardan como porcentaje
// (ej: 35.00 = 35%), no como fracción.
export const cotizadorConfig = pgTable('cotizador_config', {
  id: integer('id').primaryKey().default(1),
  margenPct: decimal('margen_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  cargoSetupPersonalizado: decimal('cargo_setup_personalizado', { precision: 12, scale: 2 }).notNull().default('0'),
  alfajoresPorCaja: integer('alfajores_por_caja').notNull().default(12),
  validezDias: integer('validez_dias').notNull().default(7),
  topeDescuentoPct: decimal('tope_descuento_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  condicionesComerciales: text('condiciones_comerciales'),
  // Cláusula extra que solo se agrega al PDF cuando el packaging es personalizado
  condicionesPackagingPersonalizado: text('condiciones_packaging_personalizado'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
})

// cantidadMax null = sin tope (último escalón abierto)
export const escalonesVolumen = pgTable('escalones_volumen', {
  id: uuid('id').defaultRandom().primaryKey(),
  cantidadMin: integer('cantidad_min').notNull(),
  cantidadMax: integer('cantidad_max'),
  descuentoPct: decimal('descuento_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  orden: integer('orden').notNull(),
}, (t) => [
  index('escalones_volumen_orden_idx').on(t.orden),
])

// ─── Cotizador: propuestas ────────────────────────────────────────────────────

export const packagingPropuestaEnum = pgEnum('packaging_propuesta', ['cristal', 'personalizado'])
export const estadoPropuestaEnum = pgEnum('estado_propuesta', [
  'borrador', 'pendiente_aprobacion', 'aprobada', 'enviada', 'aceptada', 'rechazada', 'vencida',
])

// snapshot congela los parámetros vigentes al cotizar (precios de insumos,
// receta, margen, escalones, setup, validez) y resultado el desglose calculado
// con sus 3 escenarios. Una propuesta se reconstruye siempre desde su snapshot,
// nunca desde la config actual. numero sale de document_counters ('propuesta').
export const propuestas = pgTable('propuestas', {
  id: uuid('id').defaultRandom().primaryKey(),
  numero: integer('numero').notNull(),
  /** Destinatario: un lead o un cliente, nunca los dos (check propuestas_destinatario_check) */
  leadId: uuid('lead_id').references(() => leads.id),
  clienteId: uuid('cliente_id').references(() => clientes.id),
  cantidad: integer('cantidad').notNull(),
  gramaje: integer('gramaje').notNull(),
  packaging: packagingPropuestaEnum('packaging').notNull(),
  descuentoManualPct: decimal('descuento_manual_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  snapshot: jsonb('snapshot').notNull(),
  resultado: jsonb('resultado').notNull(),
  estado: estadoPropuestaEnum('estado').notNull().default('borrador'),
  vigenteHasta: date('vigente_hasta').notNull(),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  aprobadoPor: uuid('aprobado_por').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  uniqueIndex('propuestas_numero_idx').on(t.numero),
  index('propuestas_lead_idx').on(t.leadId),
  index('propuestas_cliente_idx').on(t.clienteId),
  index('propuestas_estado_idx').on(t.estado),
  check('propuestas_destinatario_check', sql`num_nonnulls(${t.leadId}, ${t.clienteId}) = 1`),
])

export const gastos = pgTable('gastos', {
  id: uuid('id').defaultRandom().primaryKey(),
  fecha: timestamp('fecha', { mode: 'date' }).notNull(),
  categoriaId: uuid('categoria_id').notNull().references(() => gastoCategorias.id),
  monto: decimal('monto', { precision: 12, scale: 2 }).notNull(),
  descripcion: text('descripcion'),
  proveedorId: uuid('proveedor_id').references(() => proveedores.id),
  comprobante: text('comprobante'),
  metodoPago: metodoPagoEnum('metodo_pago'),
  registradoPor: uuid('registrado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { mode: 'date' }),
}, (t) => [
  index('gastos_fecha_idx').on(t.fecha),
  index('gastos_categoria_idx').on(t.categoriaId),
])

// ─── Envíos masivos de plantillas (Operación → Envíos masivos) ────────────────
// Ver lib/envios-masivos/. Un envío = una plantilla a un grupo de leads, ahora
// o programado. Cada destinatario guarda su estado y el mensaje del chat.

export const enviosMasivos = pgTable('envios_masivos', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  templateName: text('template_name').notNull(),
  templateLang: text('template_lang').notNull(),
  /** Cuerpo de la plantilla al momento de crear el envío (con {{n}} sin resolver) */
  templateBody: text('template_body').notNull(),
  /** Filtros con los que se armó el grupo (para mostrarlos después) */
  filtros: jsonb('filtros').notNull().default('{}'),
  estado: estadoEnvioMasivoEnum('estado').notNull().default('programado'),
  programadoAt: timestamp('programado_at', { mode: 'date' }).notNull(),
  iniciadoAt: timestamp('iniciado_at', { mode: 'date' }),
  finalizadoAt: timestamp('finalizado_at', { mode: 'date' }),
  total: integer('total').notNull().default(0),
  enviados: integer('enviados').notNull().default(0),
  fallidos: integer('fallidos').notNull().default(0),
  omitidos: integer('omitidos').notNull().default(0),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('envios_masivos_estado_prog_idx').on(t.estado, t.programadoAt),
])

export const enviosMasivosDestinatarios = pgTable('envios_masivos_destinatarios', {
  id: uuid('id').defaultRandom().primaryKey(),
  envioId: uuid('envio_id').notNull().references(() => enviosMasivos.id, { onDelete: 'cascade' }),
  leadId: uuid('lead_id').notNull().references(() => leads.id),
  conversationId: uuid('conversation_id').references(() => conversations.id),
  estado: estadoDestinatarioEnvioEnum('estado').notNull().default('pendiente'),
  /** Por qué se omitió o falló */
  motivo: text('motivo'),
  messageId: uuid('message_id').references(() => messages.id),
  enviadoAt: timestamp('enviado_at', { mode: 'date' }),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  index('envios_dest_envio_idx').on(t.envioId, t.estado),
  index('envios_dest_lead_idx').on(t.leadId, t.enviadoAt),
])

// ─── Mails: plantillas, cadenas, campañas y registro de envíos (lib/mails) ───

export const mails = pgTable('mails', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Identifica a los que vienen cargados de fábrica (m1, x7…); null en los creados desde el CRM */
  clave: text('clave').unique(),
  nombre: text('nombre').notNull(),
  asunto: text('asunto').notNull(),
  previo: text('previo').notNull().default(''),
  /** { html }, o los bloques de lib/mails/contenido.ts en los que vinieron cargados y no se editaron */
  contenido: jsonb('contenido').notNull(),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  archivadoAt: timestamp('archivado_at', { mode: 'date', withTimezone: true }),
})

export const mailCadenas = pgTable('mail_cadenas', {
  id: uuid('id').defaultRandom().primaryKey(),
  clave: text('clave').unique(),
  nombre: text('nombre').notNull(),
  /** 'propuesta' = arranca al salir la propuesta · 'compra' = arranca al ganarse el lead */
  disparador: text('disparador').notNull(),
  /** Códigos de lib/leads/arquetipo.ts; vacío = cualquiera */
  arquetipos: jsonb('arquetipos').$type<string[]>().notNull().default([]),
  activa: boolean('activa').notNull().default(false),
  /** Solo entran solos los leads con el disparador posterior a esta fecha */
  activadaAt: timestamp('activada_at', { mode: 'date', withTimezone: true }),
  orden: integer('orden').notNull().default(0),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  archivadaAt: timestamp('archivada_at', { mode: 'date', withTimezone: true }),
})

export const mailPasos = pgTable('mail_pasos', {
  id: uuid('id').defaultRandom().primaryKey(),
  cadenaId: uuid('cadena_id').notNull().references(() => mailCadenas.id, { onDelete: 'cascade' }),
  mailId: uuid('mail_id').notNull().references(() => mails.id),
  /** Días desde que el lead entró a la cadena */
  dia: integer('dia').notNull(),
}, (t) => [
  uniqueIndex('mail_pasos_cadena_mail_idx').on(t.cadenaId, t.mailId),
])

export const mailInscripciones = pgTable('mail_inscripciones', {
  id: uuid('id').defaultRandom().primaryKey(),
  cadenaId: uuid('cadena_id').notNull().references(() => mailCadenas.id),
  leadId: uuid('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  /** activa | pausada | terminada | detenida */
  estado: text('estado').notNull().default('activa'),
  motivo: text('motivo'),
  /** La puso una persona: no se saca aunque el arquetipo sea de otra cadena */
  manual: boolean('manual').notNull().default(false),
  inicioAt: timestamp('inicio_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  /** Día del último paso que salió y cuándo salió: de ahí se cuenta el próximo */
  ultimoDia: integer('ultimo_dia'),
  ultimoEnvioAt: timestamp('ultimo_envio_at', { mode: 'date', withTimezone: true }),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('mail_insc_cadena_lead_idx').on(t.cadenaId, t.leadId),
  // Un lead recibe una sola cadena a la vez
  uniqueIndex('mail_insc_lead_vigente_idx').on(t.leadId).where(sql`${t.estado} IN ('activa','pausada')`),
])

export const mailCampanas = pgTable('mail_campanas', {
  id: uuid('id').defaultRandom().primaryKey(),
  nombre: text('nombre').notNull(),
  mailId: uuid('mail_id').notNull().references(() => mails.id),
  filtros: jsonb('filtros').notNull().default({}),
  programadaAt: timestamp('programada_at', { mode: 'date', withTimezone: true }).notNull(),
  canceladaAt: timestamp('cancelada_at', { mode: 'date', withTimezone: true }),
  creadoPor: uuid('creado_por').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
})

/** Un mail a un lead: la cola de salida y el registro de lo que pasó con él. */
export const mailEnvios = pgTable('mail_envios', {
  /** También es la clave de los enlaces de seguimiento y de baja */
  id: uuid('id').defaultRandom().primaryKey(),
  leadId: uuid('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  mailId: uuid('mail_id').notNull().references(() => mails.id),
  /** De dónde salió: cadena, campaña o (si ambos son null) a mano desde la ficha */
  inscripcionId: uuid('inscripcion_id').references(() => mailInscripciones.id, { onDelete: 'set null' }),
  cadenaId: uuid('cadena_id').references(() => mailCadenas.id),
  campanaId: uuid('campana_id').references(() => mailCampanas.id),
  dia: integer('dia'),
  email: text('email').notNull(),
  asunto: text('asunto').notNull(),
  /** Copia exacta de lo enviado (sin el pixel) */
  html: text('html'),
  enlaces: jsonb('enlaces').$type<string[]>().notNull().default([]),
  /** pendiente | enviado | entregado | rebotado | spam | fallido | omitido | cancelado */
  estado: text('estado').notNull().default('pendiente'),
  motivo: text('motivo'),
  intentos: integer('intentos').notNull().default(0),
  programadoAt: timestamp('programado_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
  resendId: text('resend_id'),
  enviadoAt: timestamp('enviado_at', { mode: 'date', withTimezone: true }),
  entregadoAt: timestamp('entregado_at', { mode: 'date', withTimezone: true }),
  abiertoAt: timestamp('abierto_at', { mode: 'date', withTimezone: true }),
  aperturas: integer('aperturas').notNull().default(0),
  clicAt: timestamp('clic_at', { mode: 'date', withTimezone: true }),
  clics: integer('clics').notNull().default(0),
  creadoPor: uuid('creado_por').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('mail_envios_insc_mail_idx').on(t.inscripcionId, t.mailId).where(sql`${t.inscripcionId} IS NOT NULL`),
  uniqueIndex('mail_envios_campana_lead_idx').on(t.campanaId, t.leadId).where(sql`${t.campanaId} IS NOT NULL`),
  uniqueIndex('mail_envios_resend_idx').on(t.resendId),
  index('mail_envios_lead_idx').on(t.leadId, t.createdAt),
  index('mail_envios_cola_idx').on(t.estado, t.programadoAt),
  index('mail_envios_enviado_idx').on(t.enviadoAt),
])

/** Direcciones a las que no se les escribe más. */
export const mailBajas = pgTable('mail_bajas', {
  /** En minúsculas */
  email: text('email').primaryKey(),
  /** baja | rebote | spam */
  motivo: text('motivo').notNull(),
  createdAt: timestamp('created_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
})

export const mailConfig = pgTable('mail_config', {
  id: integer('id').primaryKey().default(1),
  /** Interruptor general: apagado no sale ningún mail */
  activo: boolean('activo').notNull().default(false),
  remitenteNombre: text('remitente_nombre').notNull().default('Rodolfo Romero de ALIPRO'),
  remitenteEmail: text('remitente_email').notNull().default(''),
  responderA: text('responder_a').notNull().default(''),
  topeDiario: integer('tope_diario').notNull().default(90),
  horaDesde: integer('hora_desde').notNull().default(9),
  horaHasta: integer('hora_hasta').notNull().default(20),
  finDeSemana: boolean('fin_de_semana').notNull().default(true),
  /** Problema de la cuenta de envío (clave, dominio, cupo); se borra al volver a salir uno */
  ultimoError: text('ultimo_error'),
  updatedAt: timestamp('updated_at', { mode: 'date', withTimezone: true }).notNull().defaultNow(),
})

// ─── Gasto en publicidad ──────────────────────────────────────────────────────
// Lo gastado por mes en cada canal pago, cargado a mano en Fuentes de leads
// para ver cuánto cuesta cada cliente (lib/fuentes/gasto.ts).

export const gastoPublicidad = pgTable('gasto_publicidad', {
  /** YYYY-MM */
  mes: text('mes').notNull(),
  canal: text('canal').notNull(),
  monto: decimal('monto', { precision: 14, scale: 2 }).notNull(),
  actualizadoPor: uuid('actualizado_por').references(() => users.id),
  updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.mes, t.canal] }),
])

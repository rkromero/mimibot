import { relations } from 'drizzle-orm'
import {
  users, accounts, sessions,
  leads, contacts, conversations, messages, attachments,
  pipelineStages, tags, leadTags, activityLog, botConfig,
  clientes, productos, pedidos, pedidoItems, movimientosCC, aplicacionesPago, stockMovements,
  actividadesCliente, metas, auditLogMetas,
  territorios, territorioAgente, territorioGerente, historialTeritorioCliente,
  marcas, usuarioMarcas,
  insumos, recetas, recetaItems, propuestas,
} from './schema'

export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(accounts),
  sessions: many(sessions),
  leads: many(leads, { relationName: 'assignedLeads' }),
  sentMessages: many(messages, { relationName: 'senderMessages' }),
  activityLogs: many(activityLog),
  clientesAsignados: many(clientes, { relationName: 'clientesAsignados' }),
  clientesCreados: many(clientes, { relationName: 'clientesCreados' }),
  clientesConvertidos: many(clientes, { relationName: 'clientesConvertidos' }),
  metasVendedor: many(metas, { relationName: 'metasVendedor' }),
  metasCreadas: many(metas, { relationName: 'metasCreadas' }),
  auditsMetas: many(auditLogMetas, { relationName: 'auditsMetas' }),
  territoriosComoAgente: many(territorioAgente, { relationName: 'agenteEnTerritorios' }),
  territoriosComoGerente: many(territorioGerente, { relationName: 'gerenteDeTerritorios' }),
  territoriosCreados: many(territorios, { relationName: 'territoriosCreados' }),
  pedidosComoVendedor: many(pedidos, { relationName: 'pedidosComoVendedor' }),
  pedidosCargados: many(pedidos, { relationName: 'pedidosCargados' }),
  marcas: many(usuarioMarcas),
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}))


export const leadsRelations = relations(leads, ({ one, many }) => ({
  contact: one(contacts, { fields: [leads.contactId], references: [contacts.id] }),
  stage: one(pipelineStages, { fields: [leads.stageId], references: [pipelineStages.id] }),
  assignedUser: one(users, {
    fields: [leads.assignedTo],
    references: [users.id],
    relationName: 'assignedLeads',
  }),
  conversation: one(conversations, { fields: [leads.id], references: [conversations.leadId] }),
  tags: many(leadTags),
  activityLog: many(activityLog),
}))

export const contactsRelations = relations(contacts, ({ many }) => ({
  leads: many(leads),
}))

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  lead: one(leads, { fields: [conversations.leadId], references: [leads.id] }),
  cliente: one(clientes, { fields: [conversations.clienteId], references: [clientes.id] }),
  messages: many(messages),
}))

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
    relationName: 'senderMessages',
  }),
  attachments: many(attachments),
}))

export const attachmentsRelations = relations(attachments, ({ one }) => ({
  message: one(messages, { fields: [attachments.messageId], references: [messages.id] }),
}))

export const pipelineStagesRelations = relations(pipelineStages, ({ many }) => ({
  leads: many(leads),
}))

export const tagsRelations = relations(tags, ({ many }) => ({
  leadTags: many(leadTags),
}))

export const leadTagsRelations = relations(leadTags, ({ one }) => ({
  lead: one(leads, { fields: [leadTags.leadId], references: [leads.id] }),
  tag: one(tags, { fields: [leadTags.tagId], references: [tags.id] }),
}))

export const activityLogRelations = relations(activityLog, ({ one }) => ({
  lead: one(leads, { fields: [activityLog.leadId], references: [leads.id] }),
  user: one(users, { fields: [activityLog.userId], references: [users.id] }),
}))

// ─── Territorios Relations ────────────────────────────────────────────────────

export const territoriosRelations = relations(territorios, ({ one, many }) => ({
  creadoPor: one(users, { fields: [territorios.creadoPor], references: [users.id], relationName: 'territoriosCreados' }),
  agentes: many(territorioAgente),
  gerentes: many(territorioGerente),
  clientes: many(clientes),
  historialCambios: many(historialTeritorioCliente, { relationName: 'territorioNuevo' }),
}))

export const territorioAgenteRelations = relations(territorioAgente, ({ one }) => ({
  territorio: one(territorios, { fields: [territorioAgente.territorioId], references: [territorios.id] }),
  agente: one(users, { fields: [territorioAgente.agenteId], references: [users.id], relationName: 'agenteEnTerritorios' }),
}))

export const territorioGerenteRelations = relations(territorioGerente, ({ one }) => ({
  territorio: one(territorios, { fields: [territorioGerente.territorioId], references: [territorios.id] }),
  gerente: one(users, { fields: [territorioGerente.gerenteId], references: [users.id], relationName: 'gerenteDeTerritorios' }),
}))

export const historialTeritorioClienteRelations = relations(historialTeritorioCliente, ({ one }) => ({
  cliente: one(clientes, { fields: [historialTeritorioCliente.clienteId], references: [clientes.id] }),
  territorioAnterior: one(territorios, {
    fields: [historialTeritorioCliente.territorioAnteriorId],
    references: [territorios.id],
    relationName: 'territorioAnterior',
  }),
  territorioNuevo: one(territorios, {
    fields: [historialTeritorioCliente.territorioNuevoId],
    references: [territorios.id],
    relationName: 'territorioNuevo',
  }),
  cambiadoPor: one(users, { fields: [historialTeritorioCliente.cambiadoPor], references: [users.id] }),
}))

// ─── CRM Relations ────────────────────────────────────────────────────────────

export const clientesRelations = relations(clientes, ({ one, many }) => ({
  lead: one(leads, { fields: [clientes.leadId], references: [leads.id] }),
  territorio: one(territorios, { fields: [clientes.territorioId], references: [territorios.id] }),
  asignadoA: one(users, { fields: [clientes.asignadoA], references: [users.id], relationName: 'clientesAsignados' }),
  creadoPor: one(users, { fields: [clientes.creadoPor], references: [users.id], relationName: 'clientesCreados' }),
  vendedorConversion: one(users, { fields: [clientes.vendedorConversionId], references: [users.id], relationName: 'clientesConvertidos' }),
  pedidos: many(pedidos),
  movimientosCC: many(movimientosCC),
  actividades: many(actividadesCliente),
  historialTerritorios: many(historialTeritorioCliente),
}))

export const actividadesClienteRelations = relations(actividadesCliente, ({ one }) => ({
  cliente: one(clientes, { fields: [actividadesCliente.clienteId], references: [clientes.id] }),
  asignadoA: one(users, { fields: [actividadesCliente.asignadoA], references: [users.id], relationName: 'actividadesAsignadas' }),
  creadoPor: one(users, { fields: [actividadesCliente.creadoPor], references: [users.id], relationName: 'actividadesCreadas' }),
}))

export const productosRelations = relations(productos, ({ one, many }) => ({
  creadoPor: one(users, { fields: [productos.creadoPor], references: [users.id] }),
  marca: one(marcas, { fields: [productos.marcaId], references: [marcas.id] }),
  receta: one(recetas, { fields: [productos.recetaId], references: [recetas.id] }),
  items: many(pedidoItems),
  stockMovements: many(stockMovements),
}))

// ─── Marcas Relations ─────────────────────────────────────────────────────────

export const marcasRelations = relations(marcas, ({ many }) => ({
  productos: many(productos),
  usuarios: many(usuarioMarcas),
}))

export const usuarioMarcasRelations = relations(usuarioMarcas, ({ one }) => ({
  usuario: one(users, { fields: [usuarioMarcas.usuarioId], references: [users.id] }),
  marca: one(marcas, { fields: [usuarioMarcas.marcaId], references: [marcas.id] }),
}))

export const pedidosRelations = relations(pedidos, ({ one, many }) => ({
  cliente: one(clientes, { fields: [pedidos.clienteId], references: [clientes.id] }),
  vendedor: one(users, { fields: [pedidos.vendedorId], references: [users.id], relationName: 'pedidosComoVendedor' }),
  creadoPor: one(users, { fields: [pedidos.creadoPor], references: [users.id], relationName: 'pedidosCargados' }),
  territorioImputado: one(territorios, { fields: [pedidos.territorioIdImputado], references: [territorios.id] }),
  items: many(pedidoItems),
  aplicaciones: many(aplicacionesPago),
  stockMovements: many(stockMovements),
}))

export const pedidoItemsRelations = relations(pedidoItems, ({ one }) => ({
  pedido: one(pedidos, { fields: [pedidoItems.pedidoId], references: [pedidos.id] }),
  producto: one(productos, { fields: [pedidoItems.productoId], references: [productos.id] }),
}))

export const movimientosCCRelations = relations(movimientosCC, ({ one, many }) => ({
  cliente: one(clientes, { fields: [movimientosCC.clienteId], references: [clientes.id] }),
  pedido: one(pedidos, { fields: [movimientosCC.pedidoId], references: [pedidos.id] }),
  registradoPor: one(users, { fields: [movimientosCC.registradoPor], references: [users.id] }),
  aplicaciones: many(aplicacionesPago),
}))

export const aplicacionesPagoRelations = relations(aplicacionesPago, ({ one }) => ({
  movimientoCredito: one(movimientosCC, { fields: [aplicacionesPago.movimientoCreditoId], references: [movimientosCC.id] }),
  pedido: one(pedidos, { fields: [aplicacionesPago.pedidoId], references: [pedidos.id] }),
}))

export const metasRelations = relations(metas, ({ one, many }) => ({
  vendedor: one(users, { fields: [metas.vendedorId], references: [users.id], relationName: 'metasVendedor' }),
  creadoPor: one(users, { fields: [metas.creadoPor], references: [users.id], relationName: 'metasCreadas' }),
  auditLog: many(auditLogMetas),
}))

export const auditLogMetasRelations = relations(auditLogMetas, ({ one }) => ({
  meta: one(metas, { fields: [auditLogMetas.metaId], references: [metas.id] }),
  cambiadoPor: one(users, { fields: [auditLogMetas.cambiadoPor], references: [users.id], relationName: 'auditsMetas' }),
}))

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  producto: one(productos, { fields: [stockMovements.productoId], references: [productos.id] }),
  pedido: one(pedidos, { fields: [stockMovements.pedidoId], references: [pedidos.id] }),
  registradoPor: one(users, { fields: [stockMovements.registradoPor], references: [users.id] }),
}))

// ─── Cotizador Relations ──────────────────────────────────────────────────────

export const insumosRelations = relations(insumos, ({ many }) => ({
  recetaItems: many(recetaItems),
}))

export const recetasRelations = relations(recetas, ({ one, many }) => ({
  items: many(recetaItems),
  cliente: one(clientes, { fields: [recetas.clienteId], references: [clientes.id] }),
}))

export const recetaItemsRelations = relations(recetaItems, ({ one }) => ({
  receta: one(recetas, { fields: [recetaItems.recetaId], references: [recetas.id] }),
  insumo: one(insumos, { fields: [recetaItems.insumoId], references: [insumos.id] }),
}))

export const propuestasRelations = relations(propuestas, ({ one }) => ({
  lead: one(leads, { fields: [propuestas.leadId], references: [leads.id] }),
  cliente: one(clientes, { fields: [propuestas.clienteId], references: [clientes.id] }),
  creadoPor: one(users, { fields: [propuestas.creadoPor], references: [users.id], relationName: 'propuestasCreadas' }),
  aprobadoPor: one(users, { fields: [propuestas.aprobadoPor], references: [users.id], relationName: 'propuestasAprobadas' }),
}))

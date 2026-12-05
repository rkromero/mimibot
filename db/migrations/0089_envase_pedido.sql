ALTER TABLE "pedidos" ADD COLUMN IF NOT EXISTS "envase" text;--> statement-breakpoint
ALTER TABLE "clientes" ADD COLUMN IF NOT EXISTS "envase" text;

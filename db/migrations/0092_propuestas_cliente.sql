ALTER TABLE "propuestas" ADD COLUMN IF NOT EXISTS "cliente_id" uuid REFERENCES "clientes"("id");
--> statement-breakpoint
ALTER TABLE "propuestas" ALTER COLUMN "lead_id" DROP NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "propuestas_cliente_idx" ON "propuestas" ("cliente_id");
--> statement-breakpoint
ALTER TABLE "propuestas" DROP CONSTRAINT IF EXISTS "propuestas_destinatario_check";
--> statement-breakpoint
ALTER TABLE "propuestas" ADD CONSTRAINT "propuestas_destinatario_check" CHECK (num_nonnulls("lead_id", "cliente_id") = 1);

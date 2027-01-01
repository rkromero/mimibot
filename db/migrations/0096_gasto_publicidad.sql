CREATE TABLE IF NOT EXISTS "gasto_publicidad" (
  "mes" text NOT NULL,
  "canal" text NOT NULL,
  "monto" numeric(14, 2) NOT NULL,
  "actualizado_por" uuid REFERENCES "users"("id"),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "gasto_publicidad_mes_canal_pk" PRIMARY KEY ("mes", "canal")
);

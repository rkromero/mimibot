CREATE TABLE "mail_bajas" (
	"email" text PRIMARY KEY NOT NULL,
	"motivo" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_cadenas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clave" text,
	"nombre" text NOT NULL,
	"disparador" text NOT NULL,
	"arquetipos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"activa" boolean DEFAULT false NOT NULL,
	"activada_at" timestamp with time zone,
	"orden" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archivada_at" timestamp with time zone,
	CONSTRAINT "mail_cadenas_clave_unique" UNIQUE("clave")
);
--> statement-breakpoint
CREATE TABLE "mail_campanas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"mail_id" uuid NOT NULL,
	"filtros" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"programada_at" timestamp with time zone NOT NULL,
	"cancelada_at" timestamp with time zone,
	"creado_por" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_config" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"activo" boolean DEFAULT false NOT NULL,
	"remitente_nombre" text DEFAULT 'Rodolfo Romero de ALIPRO' NOT NULL,
	"remitente_email" text DEFAULT '' NOT NULL,
	"responder_a" text DEFAULT '' NOT NULL,
	"tope_diario" integer DEFAULT 90 NOT NULL,
	"hora_desde" integer DEFAULT 9 NOT NULL,
	"hora_hasta" integer DEFAULT 20 NOT NULL,
	"fin_de_semana" boolean DEFAULT true NOT NULL,
	"ultimo_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_envios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"mail_id" uuid NOT NULL,
	"inscripcion_id" uuid,
	"cadena_id" uuid,
	"campana_id" uuid,
	"dia" integer,
	"email" text NOT NULL,
	"asunto" text NOT NULL,
	"html" text,
	"enlaces" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"motivo" text,
	"intentos" integer DEFAULT 0 NOT NULL,
	"programado_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resend_id" text,
	"enviado_at" timestamp with time zone,
	"entregado_at" timestamp with time zone,
	"abierto_at" timestamp with time zone,
	"aperturas" integer DEFAULT 0 NOT NULL,
	"clic_at" timestamp with time zone,
	"clics" integer DEFAULT 0 NOT NULL,
	"creado_por" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_inscripciones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cadena_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"estado" text DEFAULT 'activa' NOT NULL,
	"motivo" text,
	"manual" boolean DEFAULT false NOT NULL,
	"inicio_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_dia" integer,
	"ultimo_envio_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_pasos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cadena_id" uuid NOT NULL,
	"mail_id" uuid NOT NULL,
	"dia" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clave" text,
	"nombre" text NOT NULL,
	"asunto" text NOT NULL,
	"previo" text DEFAULT '' NOT NULL,
	"contenido" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archivado_at" timestamp with time zone,
	CONSTRAINT "mails_clave_unique" UNIQUE("clave")
);
--> statement-breakpoint
ALTER TABLE "mail_campanas" ADD CONSTRAINT "mail_campanas_mail_id_mails_id_fk" FOREIGN KEY ("mail_id") REFERENCES "public"."mails"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_campanas" ADD CONSTRAINT "mail_campanas_creado_por_users_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_envios" ADD CONSTRAINT "mail_envios_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_envios" ADD CONSTRAINT "mail_envios_mail_id_mails_id_fk" FOREIGN KEY ("mail_id") REFERENCES "public"."mails"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_envios" ADD CONSTRAINT "mail_envios_inscripcion_id_mail_inscripciones_id_fk" FOREIGN KEY ("inscripcion_id") REFERENCES "public"."mail_inscripciones"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_envios" ADD CONSTRAINT "mail_envios_cadena_id_mail_cadenas_id_fk" FOREIGN KEY ("cadena_id") REFERENCES "public"."mail_cadenas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_envios" ADD CONSTRAINT "mail_envios_campana_id_mail_campanas_id_fk" FOREIGN KEY ("campana_id") REFERENCES "public"."mail_campanas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_envios" ADD CONSTRAINT "mail_envios_creado_por_users_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_inscripciones" ADD CONSTRAINT "mail_inscripciones_cadena_id_mail_cadenas_id_fk" FOREIGN KEY ("cadena_id") REFERENCES "public"."mail_cadenas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_inscripciones" ADD CONSTRAINT "mail_inscripciones_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_pasos" ADD CONSTRAINT "mail_pasos_cadena_id_mail_cadenas_id_fk" FOREIGN KEY ("cadena_id") REFERENCES "public"."mail_cadenas"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mail_pasos" ADD CONSTRAINT "mail_pasos_mail_id_mails_id_fk" FOREIGN KEY ("mail_id") REFERENCES "public"."mails"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "mail_envios_insc_mail_idx" ON "mail_envios" USING btree ("inscripcion_id","mail_id") WHERE "mail_envios"."inscripcion_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "mail_envios_campana_lead_idx" ON "mail_envios" USING btree ("campana_id","lead_id") WHERE "mail_envios"."campana_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "mail_envios_resend_idx" ON "mail_envios" USING btree ("resend_id");
--> statement-breakpoint
CREATE INDEX "mail_envios_lead_idx" ON "mail_envios" USING btree ("lead_id","created_at");
--> statement-breakpoint
CREATE INDEX "mail_envios_cola_idx" ON "mail_envios" USING btree ("estado","programado_at");
--> statement-breakpoint
CREATE INDEX "mail_envios_enviado_idx" ON "mail_envios" USING btree ("enviado_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "mail_insc_cadena_lead_idx" ON "mail_inscripciones" USING btree ("cadena_id","lead_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "mail_insc_lead_vigente_idx" ON "mail_inscripciones" USING btree ("lead_id") WHERE "mail_inscripciones"."estado" IN ('activa','pausada');
--> statement-breakpoint
CREATE UNIQUE INDEX "mail_pasos_cadena_mail_idx" ON "mail_pasos" USING btree ("cadena_id","mail_id");

-- Migração idempotente: tabela normalizada de patrocinadores geolocalizados
-- Segura para reexecução em ambientes de produção (Cloud SQL PostgreSQL)

CREATE TABLE IF NOT EXISTS "sponsors" (
	"id" serial PRIMARY KEY NOT NULL,
	"sponsor_key" varchar(64) NOT NULL,
	"nome" varchar(120) NOT NULL,
	"categoria" varchar(80) NOT NULL,
	"logo_url" text,
	"cta_url" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sponsors_sponsor_key_unique" UNIQUE("sponsor_key")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_sponsors_ativo_lat_lng" ON "sponsors" USING btree ("ativo","lat","lng");

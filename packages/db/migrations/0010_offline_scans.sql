CREATE TYPE "public"."offline_outcome" AS ENUM('ok', 'warn', 'denied', 'repeat', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."offline_shown" AS ENUM('ok', 'warn', 'denied', 'unknown');--> statement-breakpoint
CREATE TABLE "offline_scans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"scanned_at" timestamp with time zone NOT NULL,
	"scanned_code_hash" text NOT NULL,
	"member_id" uuid,
	"checkin_id" uuid,
	"shown" "offline_shown" NOT NULL,
	"outcome" "offline_outcome" NOT NULL,
	"reason" "checkin_reason",
	"mismatch" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offline_scans_org_id_idempotency_key_unique" UNIQUE("org_id","idempotency_key"),
	CONSTRAINT "offline_scans_mismatch_matches" CHECK ("offline_scans"."mismatch" = (("offline_scans"."shown" in ('ok', 'warn')) <> ("offline_scans"."outcome" in ('ok', 'warn')))),
	CONSTRAINT "offline_scans_checkin_matches_outcome" CHECK (("offline_scans"."checkin_id" is not null) = ("offline_scans"."outcome" in ('ok', 'warn', 'denied'))),
	CONSTRAINT "offline_scans_member_matches_outcome" CHECK (("offline_scans"."member_id" is null) = ("offline_scans"."outcome" = 'unknown')),
	CONSTRAINT "offline_scans_code_hash_format" CHECK ("offline_scans"."scanned_code_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "offline_scans" ADD CONSTRAINT "offline_scans_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_scans" ADD CONSTRAINT "offline_scans_device_same_org_fk" FOREIGN KEY ("org_id","device_id") REFERENCES "public"."devices"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_scans" ADD CONSTRAINT "offline_scans_member_same_org_fk" FOREIGN KEY ("org_id","member_id") REFERENCES "public"."members"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_scans" ADD CONSTRAINT "offline_scans_checkin_same_org_fk" FOREIGN KEY ("org_id","checkin_id") REFERENCES "public"."checkins"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offline_scans_org_id_mismatch_scanned_at_idx" ON "offline_scans" USING btree ("org_id","scanned_at") WHERE "offline_scans"."mismatch";
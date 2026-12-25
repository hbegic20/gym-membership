CREATE TYPE "public"."checkin_method" AS ENUM('qr', 'card', 'tag', 'screen', 'manual');--> statement-breakpoint
CREATE TYPE "public"."checkin_reason" AS ENUM('active', 'expiring_soon', 'in_grace_period', 'few_visits_left', 'member_pending', 'membership_frozen', 'membership_expired', 'no_visits_left', 'code_blocked', 'code_expired', 'staff_override');--> statement-breakpoint
CREATE TYPE "public"."checkin_result" AS ENUM('ok', 'warn', 'denied');--> statement-breakpoint
CREATE TYPE "public"."credential_type" AS ENUM('qr', 'card', 'tag');--> statement-breakpoint
CREATE TYPE "public"."device_kind" AS ENUM('reception_pc', 'entrance_screen', 'tablet');--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "device_kind" NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "devices_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "devices_token_hash_is_sha256_hex" CHECK ("devices"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "devices_name_length" CHECK (length(btrim("devices"."name")) between 1 and 60),
	CONSTRAINT "devices_revoked_together" CHECK (("devices"."revoked_at" is null) = ("devices"."revoked_by" is null))
);
--> statement-breakpoint
CREATE TABLE "credentials" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"type" "credential_type" NOT NULL,
	"code" text,
	"qr_handle" text,
	"qr_secret" text,
	"issued_by" uuid,
	"blocked_at" timestamp with time zone,
	"blocked_by" uuid,
	"block_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credentials_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "credentials_org_id_member_id_id_unique" UNIQUE("org_id","member_id","id"),
	CONSTRAINT "credentials_org_id_code_unique" UNIQUE("org_id","code"),
	CONSTRAINT "credentials_org_id_qr_handle_unique" UNIQUE("org_id","qr_handle"),
	CONSTRAINT "credentials_shape" CHECK (("credentials"."type" = 'qr' and "credentials"."code" is null and "credentials"."qr_handle" is not null and "credentials"."qr_secret" is not null)
        or ("credentials"."type" <> 'qr' and "credentials"."code" is not null and "credentials"."qr_handle" is null and "credentials"."qr_secret" is null)),
	CONSTRAINT "credentials_code_format" CHECK ("credentials"."code" is null or "credentials"."code" ~ '^[0-9A-Z-]{4,32}$'),
	CONSTRAINT "credentials_qr_handle_format" CHECK ("credentials"."qr_handle" is null or "credentials"."qr_handle" ~ '^[0-9]{11}$'),
	CONSTRAINT "credentials_qr_secret_format" CHECK ("credentials"."qr_secret" is null
        or "credentials"."qr_secret" ~ '^v[0-9]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$'),
	CONSTRAINT "credentials_blocked_together" CHECK (("credentials"."blocked_at" is null) = ("credentials"."blocked_by" is null)),
	CONSTRAINT "credentials_block_reason_shape" CHECK ("credentials"."block_reason" is null
        or ("credentials"."blocked_at" is not null and length(btrim("credentials"."block_reason")) between 3 and 500))
);
--> statement-breakpoint
CREATE TABLE "checkins" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"membership_id" uuid,
	"credential_id" uuid,
	"device_id" uuid,
	"staff_id" uuid,
	"method" "checkin_method" NOT NULL,
	"result" "checkin_result" NOT NULL,
	"reason" "checkin_reason" NOT NULL,
	"visits_left_after" integer,
	"override_of" uuid,
	"override_reason" text,
	"offline" boolean DEFAULT false NOT NULL,
	"idempotency_key" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkins_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "checkins_org_id_idempotency_key_unique" UNIQUE("org_id","idempotency_key"),
	CONSTRAINT "checkins_one_override_per_checkin" UNIQUE("override_of"),
	CONSTRAINT "checkins_credential_matches_method" CHECK (("checkins"."credential_id" is not null) = ("checkins"."method" in ('qr', 'card', 'tag'))),
	CONSTRAINT "checkins_manual_has_staff" CHECK ("checkins"."method" <> 'manual' or "checkins"."staff_id" is not null),
	CONSTRAINT "checkins_scan_has_actor" CHECK ("checkins"."method" not in ('qr', 'card', 'tag')
        or "checkins"."device_id" is not null or "checkins"."staff_id" is not null),
	CONSTRAINT "checkins_screen_has_device" CHECK ("checkins"."method" <> 'screen' or "checkins"."device_id" is not null),
	CONSTRAINT "checkins_override_shape" CHECK (("checkins"."override_of" is null and "checkins"."override_reason" is null
          and "checkins"."reason" is distinct from 'staff_override')
        or ("checkins"."override_of" is not null and "checkins"."staff_id" is not null
          and "checkins"."reason" = 'staff_override' and "checkins"."result" <> 'denied'
          and "checkins"."override_reason" is not null
          and length(btrim("checkins"."override_reason")) between 3 and 500)),
	CONSTRAINT "checkins_reason_matches_result" CHECK (case "checkins"."reason"
        when 'active' then "checkins"."result" = 'ok'
        when 'expiring_soon' then "checkins"."result" = 'warn'
        when 'in_grace_period' then "checkins"."result" = 'warn'
        when 'few_visits_left' then "checkins"."result" = 'warn'
        when 'staff_override' then "checkins"."result" in ('ok', 'warn')
        else "checkins"."result" = 'denied'
      end),
	CONSTRAINT "checkins_not_in_the_future" CHECK ("checkins"."at" <= "checkins"."created_at" + interval '5 minutes'),
	CONSTRAINT "checkins_override_not_self" CHECK ("checkins"."override_of" is null or "checkins"."override_of" <> "checkins"."id"),
	CONSTRAINT "checkins_visits_left_shape" CHECK ("checkins"."visits_left_after" is null
        or ("checkins"."visits_left_after" >= 0 and "checkins"."result" <> 'denied')),
	CONSTRAINT "checkins_idempotency_key_length" CHECK (length("checkins"."idempotency_key") between 8 and 128)
);
--> statement-breakpoint
ALTER TABLE "membership_history" ADD COLUMN "changed_by_device_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "actor_device_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_created_by_same_org_fk" FOREIGN KEY ("org_id","created_by") REFERENCES "public"."users"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_revoked_by_same_org_fk" FOREIGN KEY ("org_id","revoked_by") REFERENCES "public"."users"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_member_same_org_fk" FOREIGN KEY ("org_id","member_id") REFERENCES "public"."members"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_issued_by_same_org_fk" FOREIGN KEY ("org_id","issued_by") REFERENCES "public"."users"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_blocked_by_same_org_fk" FOREIGN KEY ("org_id","blocked_by") REFERENCES "public"."users"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_member_same_org_fk" FOREIGN KEY ("org_id","member_id") REFERENCES "public"."members"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_membership_same_member_fk" FOREIGN KEY ("org_id","member_id","membership_id") REFERENCES "public"."memberships"("org_id","member_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_credential_same_member_fk" FOREIGN KEY ("org_id","member_id","credential_id") REFERENCES "public"."credentials"("org_id","member_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_device_same_org_fk" FOREIGN KEY ("org_id","device_id") REFERENCES "public"."devices"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_staff_same_org_fk" FOREIGN KEY ("org_id","staff_id") REFERENCES "public"."users"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_override_same_org_fk" FOREIGN KEY ("org_id","override_of") REFERENCES "public"."checkins"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credentials_one_active_per_type" ON "credentials" USING btree ("org_id","member_id","type") WHERE "credentials"."blocked_at" is null;--> statement-breakpoint
CREATE INDEX "checkins_org_id_member_id_at_idx" ON "checkins" USING btree ("org_id","member_id","at");--> statement-breakpoint
CREATE INDEX "checkins_org_id_at_idx" ON "checkins" USING btree ("org_id","at");--> statement-breakpoint
ALTER TABLE "membership_history" ADD CONSTRAINT "membership_history_changed_by_device_same_org_fk" FOREIGN KEY ("org_id","changed_by_device_id") REFERENCES "public"."devices"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_device_same_org_fk" FOREIGN KEY ("org_id","actor_device_id") REFERENCES "public"."devices"("org_id","id") ON DELETE no action ON UPDATE no action;
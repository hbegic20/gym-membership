ALTER TYPE "public"."membership_change" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "valid_days" integer;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
UPDATE "plans" SET "valid_days" = 60 WHERE "type" = 'visits';--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_valid_days_for_visits" CHECK (("plans"."type" = 'visits') = ("plans"."valid_days" is not null));--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_valid_days_range" CHECK ("plans"."valid_days" is null or "plans"."valid_days" between 1 and 366);
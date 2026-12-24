DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gym_app') THEN
    CREATE ROLE gym_app NOLOGIN;
  END IF;
END;
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO gym_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gym_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gym_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON public.payments, public.audit_log, public.membership_history FROM gym_app;

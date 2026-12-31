CREATE TRIGGER offline_scans_append_only BEFORE UPDATE OR DELETE ON public.offline_scans
  FOR EACH ROW EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER offline_scans_no_truncate BEFORE TRUNCATE ON public.offline_scans
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON public.offline_scans FROM gym_app;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'readonly') THEN
    REVOKE SELECT ON public.offline_scans FROM readonly;
  END IF;
END;
$$;

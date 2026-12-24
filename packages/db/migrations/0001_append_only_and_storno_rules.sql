CREATE FUNCTION public.reject_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'GY001';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER payments_append_only BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER payments_no_truncate BEFORE TRUNCATE ON public.payments
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON public.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER membership_history_append_only BEFORE UPDATE OR DELETE ON public.membership_history
  FOR EACH ROW EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER membership_history_no_truncate BEFORE TRUNCATE ON public.membership_history
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE FUNCTION public.payments_check_storno() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
DECLARE
  original public.payments%ROWTYPE;
BEGIN
  SELECT * INTO original FROM public.payments
    WHERE org_id = NEW.org_id AND id = NEW.storno_of
    FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'storno must reverse an existing payment of the same gym, % not found', NEW.storno_of
      USING ERRCODE = 'GY002';
  END IF;
  IF original.storno_of IS NOT NULL THEN
    RAISE EXCEPTION 'payment % is a storno and cannot be stornoed', original.id
      USING ERRCODE = 'GY002';
  END IF;
  IF NEW.amount_feninga <> -original.amount_feninga
    OR NEW.member_id <> original.member_id
    OR NEW.method <> original.method
    OR NEW.membership_id IS DISTINCT FROM original.membership_id THEN
    RAISE EXCEPTION 'storno of payment % must reverse its amount, member, method and membership', original.id
      USING ERRCODE = 'GY002';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER payments_storno_matches_original BEFORE INSERT ON public.payments
  FOR EACH ROW WHEN (NEW.storno_of IS NOT NULL)
  EXECUTE FUNCTION public.payments_check_storno();

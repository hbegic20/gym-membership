CREATE TRIGGER checkins_append_only BEFORE UPDATE OR DELETE ON public.checkins
  FOR EACH ROW EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE TRIGGER checkins_no_truncate BEFORE TRUNCATE ON public.checkins
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_change();
--> statement-breakpoint
CREATE FUNCTION public.checkins_check_override() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
DECLARE
  original public.checkins%ROWTYPE;
BEGIN
  SELECT * INTO original FROM public.checkins
    WHERE org_id = NEW.org_id AND id = NEW.override_of;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'override must follow an existing check-in of the same gym, % not found', NEW.override_of
      USING ERRCODE = 'GY003';
  END IF;
  IF original.result <> 'denied' THEN
    RAISE EXCEPTION 'check-in % was not denied and cannot be overridden', original.id
      USING ERRCODE = 'GY003';
  END IF;
  IF NEW.member_id <> original.member_id THEN
    RAISE EXCEPTION 'override of check-in % must be for the same member', original.id
      USING ERRCODE = 'GY003';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER checkins_override_matches_original BEFORE INSERT ON public.checkins
  FOR EACH ROW WHEN (NEW.override_of IS NOT NULL)
  EXECUTE FUNCTION public.checkins_check_override();
--> statement-breakpoint
CREATE FUNCTION public.credentials_guard_update() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.org_id <> OLD.org_id
    OR NEW.member_id <> OLD.member_id
    OR NEW.type <> OLD.type
    OR NEW.code IS DISTINCT FROM OLD.code
    OR NEW.qr_handle IS DISTINCT FROM OLD.qr_handle
    OR NEW.issued_by IS DISTINCT FROM OLD.issued_by
    OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'credential % keeps its gym, member, type, code and issue for good', OLD.id
      USING ERRCODE = 'GY004';
  END IF;
  IF NEW.qr_secret IS DISTINCT FROM OLD.qr_secret
    AND split_part(NEW.qr_secret, '.', 1) = split_part(OLD.qr_secret, '.', 1) THEN
    RAISE EXCEPTION 'credential % keeps its QR secret; reissue the QR or re-encrypt it with a new key version', OLD.id
      USING ERRCODE = 'GY004';
  END IF;
  IF OLD.blocked_at IS NOT NULL AND (
    NEW.blocked_at IS DISTINCT FROM OLD.blocked_at
    OR NEW.blocked_by IS DISTINCT FROM OLD.blocked_by
    OR NEW.block_reason IS DISTINCT FROM OLD.block_reason) THEN
    RAISE EXCEPTION 'credential % is blocked and stays blocked', OLD.id
      USING ERRCODE = 'GY004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER credentials_guard_update BEFORE UPDATE ON public.credentials
  FOR EACH ROW EXECUTE FUNCTION public.credentials_guard_update();
--> statement-breakpoint
CREATE FUNCTION public.devices_guard_update() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.org_id <> OLD.org_id
    OR NEW.kind <> OLD.kind
    OR NEW.token_hash <> OLD.token_hash
    OR NEW.created_by <> OLD.created_by
    OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'device % keeps its gym, kind and token for good', OLD.id
      USING ERRCODE = 'GY005';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND (
    NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
    OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by) THEN
    RAISE EXCEPTION 'device % is revoked and stays revoked', OLD.id
      USING ERRCODE = 'GY005';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER devices_guard_update BEFORE UPDATE ON public.devices
  FOR EACH ROW EXECUTE FUNCTION public.devices_guard_update();
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON public.checkins FROM gym_app;
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON public.credentials, public.devices FROM gym_app;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'readonly') THEN
    REVOKE SELECT ON public.credentials, public.devices FROM readonly;
  END IF;
END;
$$;

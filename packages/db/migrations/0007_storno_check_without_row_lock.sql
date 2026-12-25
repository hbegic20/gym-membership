CREATE OR REPLACE FUNCTION public.payments_check_storno() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
DECLARE
  original public.payments%ROWTYPE;
BEGIN
  SELECT * INTO original FROM public.payments
    WHERE org_id = NEW.org_id AND id = NEW.storno_of;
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

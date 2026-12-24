BEGIN;

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS is_hot_sale boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.guard_listing_hot_sale_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_role text;
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.is_hot_sale IS NOT DISTINCT FROM OLD.is_hot_sale THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT'
    AND COALESCE(NEW.is_hot_sale, false) = false THEN
    RETURN NEW;
  END IF;

  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  SELECT role
  INTO actor_role
  FROM public.user_roles
  WHERE id = auth.uid();

  IF actor_role IS NULL OR actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only owners and admins can manage Hot Sales listings.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_listing_hot_sale_flag() FROM PUBLIC;

DROP TRIGGER IF EXISTS guard_listing_hot_sale_insert ON public.listings;
CREATE TRIGGER guard_listing_hot_sale_insert
  BEFORE INSERT ON public.listings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_listing_hot_sale_flag();

DROP TRIGGER IF EXISTS guard_listing_hot_sale_update ON public.listings;
CREATE TRIGGER guard_listing_hot_sale_update
  BEFORE UPDATE OF is_hot_sale ON public.listings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_listing_hot_sale_flag();

COMMIT;

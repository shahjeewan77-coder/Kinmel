BEGIN;

CREATE TABLE IF NOT EXISTS public.team_audit_log (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  actor_id uuid,
  action text NOT NULL,
  target_id uuid,
  target_email text,
  old_role text,
  new_role text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.team_audit_log ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.team_audit_log TO authenticated;

DROP POLICY IF EXISTS "Owners can read team audit log" ON public.team_audit_log;
CREATE POLICY "Owners can read team audit log"
  ON public.team_audit_log
  FOR SELECT
  TO authenticated
  USING (public.is_kinmel_owner());

CREATE OR REPLACE FUNCTION public.prevent_owner_self_removal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  owner_count integer;
BEGIN
  SELECT count(*)
  INTO owner_count
  FROM public.user_roles
  WHERE role = 'owner';

  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'owner' AND owner_count <= 1 THEN
      RAISE EXCEPTION 'The workspace must keep at least one owner.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.role = 'owner' AND NEW.role <> 'owner' AND owner_count <= 1 THEN
    RAISE EXCEPTION 'The workspace must keep at least one owner.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_owner_self_removal ON public.user_roles;
CREATE TRIGGER prevent_owner_self_removal
  BEFORE UPDATE OF role OR DELETE
  ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_owner_self_removal();

CREATE OR REPLACE FUNCTION public.update_team_member_role(p_target_id uuid, p_role text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  old_role text;
  target_email text;
BEGIN
  IF NOT public.is_kinmel_owner() THEN
    RAISE EXCEPTION 'Only an owner can change team roles.';
  END IF;

  IF p_target_id IS NULL THEN
    RAISE EXCEPTION 'A team member is required.';
  END IF;

  IF p_role NOT IN ('owner', 'admin', 'editor', 'responder', 'user') THEN
    RAISE EXCEPTION 'The requested role is not allowed.';
  END IF;

  IF p_target_id = auth.uid() AND p_role <> 'owner' THEN
    RAISE EXCEPTION 'You cannot remove your own owner role.';
  END IF;

  SELECT role, email
  INTO old_role, target_email
  FROM public.user_roles
  WHERE id = p_target_id
  FOR UPDATE;

  IF old_role IS NULL THEN
    RAISE EXCEPTION 'Team member was not found.';
  END IF;

  UPDATE public.user_roles
  SET role = p_role
  WHERE id = p_target_id;

  INSERT INTO public.team_audit_log (
    actor_id, action, target_id, target_email, old_role, new_role
  ) VALUES (
    auth.uid(), 'role_updated', p_target_id, target_email, old_role, p_role
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.update_team_member_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_team_member_role(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_team_member(p_target_id uuid, p_target_email text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  old_role text;
  normalized_email text := lower(btrim(coalesce(p_target_email, '')));
BEGIN
  IF NOT public.is_kinmel_owner() THEN
    RAISE EXCEPTION 'Only an owner can remove team access.';
  END IF;

  IF p_target_id IS NOT NULL THEN
    IF p_target_id = auth.uid() THEN
      RAISE EXCEPTION 'You cannot remove your own owner access.';
    END IF;

    SELECT role
    INTO old_role
    FROM public.user_roles
    WHERE id = p_target_id
    FOR UPDATE;

    IF old_role IS NULL THEN
      RAISE EXCEPTION 'Team member was not found.';
    END IF;

    DELETE FROM public.user_roles
    WHERE id = p_target_id;

    INSERT INTO public.team_audit_log (
      actor_id, action, target_id, target_email, old_role, new_role
    ) VALUES (
      auth.uid(), 'access_removed', p_target_id, normalized_email, old_role, 'user'
    );
  ELSE
    DELETE FROM public.team_invitations
    WHERE lower(email) = normalized_email
      AND used = false;

    INSERT INTO public.team_audit_log (
      actor_id, action, target_id, target_email, old_role, new_role
    ) VALUES (
      auth.uid(), 'invitation_removed', null, normalized_email, null, null
    );
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_team_member(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_team_member(uuid, text) TO authenticated;

COMMIT;

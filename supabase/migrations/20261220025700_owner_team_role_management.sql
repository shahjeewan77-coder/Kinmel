BEGIN;

ALTER TABLE public.user_roles
  DROP CONSTRAINT IF EXISTS user_roles_role_check;

ALTER TABLE public.user_roles
  ADD CONSTRAINT user_roles_role_check
  CHECK (role = ANY (ARRAY['owner', 'admin', 'editor', 'responder', 'user']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_invitations TO authenticated;

CREATE OR REPLACE FUNCTION public.is_kinmel_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE id = auth.uid()
      AND role = 'owner'
  );
$$;

REVOKE ALL ON FUNCTION public.is_kinmel_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_kinmel_owner() TO authenticated;

DROP POLICY IF EXISTS "Allow management of user roles" ON public.user_roles;
DROP POLICY IF EXISTS "Owners can manage user roles" ON public.user_roles;
CREATE POLICY "Owners can manage user roles"
  ON public.user_roles
  FOR ALL
  TO authenticated
  USING (public.is_kinmel_owner())
  WITH CHECK (public.is_kinmel_owner());

DROP POLICY IF EXISTS "Owners can manage team invitations" ON public.team_invitations;
CREATE POLICY "Owners can manage team invitations"
  ON public.team_invitations
  FOR ALL
  TO authenticated
  USING (public.is_kinmel_owner())
  WITH CHECK (public.is_kinmel_owner());

CREATE OR REPLACE FUNCTION public.assign_team_role_by_email(p_email text, p_role text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  normalized_email text := lower(btrim(coalesce(p_email, '')));
  target_user_id uuid;
BEGIN
  IF NOT public.is_kinmel_owner() THEN
    RAISE EXCEPTION 'Only an owner can assign team roles.';
  END IF;

  IF normalized_email = '' THEN
    RAISE EXCEPTION 'An email address is required.';
  END IF;

  IF p_role NOT IN ('admin', 'editor', 'responder') THEN
    RAISE EXCEPTION 'The requested team role is not allowed.';
  END IF;

  SELECT id
  INTO target_user_id
  FROM auth.users
  WHERE lower(email) = normalized_email
  LIMIT 1;

  IF target_user_id IS NULL THEN
    INSERT INTO public.team_invitations (email, role, used)
    VALUES (normalized_email, p_role, false)
    ON CONFLICT (email)
    DO UPDATE SET role = EXCLUDED.role, used = false;
    RETURN false;
  END IF;

  INSERT INTO public.user_roles (id, email, role)
  SELECT id, lower(email), p_role
  FROM auth.users
  WHERE id = target_user_id
  ON CONFLICT (id)
  DO UPDATE SET email = EXCLUDED.email, role = EXCLUDED.role;

  DELETE FROM public.team_invitations
  WHERE lower(email) = normalized_email;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_team_role_by_email(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_team_role_by_email(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_team_invitation_on_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  invited_role text;
BEGIN
  SELECT role
  INTO invited_role
  FROM public.team_invitations
  WHERE lower(email) = lower(NEW.email)
    AND used = false
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    INSERT INTO public.user_roles (id, email, role)
    VALUES (NEW.id, lower(NEW.email), invited_role)
    ON CONFLICT (id)
    DO UPDATE SET email = EXCLUDED.email, role = EXCLUDED.role;

    UPDATE public.team_invitations
    SET used = true
    WHERE lower(email) = lower(NEW.email);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_team_invitation_on_signup() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_auth_user_created_team_role ON auth.users;
CREATE TRIGGER on_auth_user_created_team_role
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_team_invitation_on_signup();

CREATE OR REPLACE FUNCTION public.prevent_owner_self_removal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.id = auth.uid() AND OLD.role = 'owner' THEN
      RAISE EXCEPTION 'You cannot remove your own owner role.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.id = auth.uid() AND OLD.role = 'owner' AND NEW.role <> 'owner' THEN
    RAISE EXCEPTION 'You cannot remove your own owner role.';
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

COMMIT;

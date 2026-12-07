-- Restricted Code Manager role (`code_manager`) for managing access codes only
-- Run in Supabase SQL Editor or via `supabase db push`

ALTER TABLE public.admin_users
  DROP CONSTRAINT IF EXISTS admin_users_role_check;

ALTER TABLE public.admin_users
  ADD CONSTRAINT admin_users_role_check
  CHECK (role IN ('admin', 'code_manager'));

CREATE OR REPLACE FUNCTION public.can_manage_codes()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = auth.uid()
      AND role IN ('admin', 'code_manager')
  );
$$;

DROP POLICY IF EXISTS "Admins can view own admin record" ON public.admin_users;
DROP POLICY IF EXISTS "Staff can view own or admins view all admin_users" ON public.admin_users;
CREATE POLICY "Staff can view own or admins view all admin_users"
  ON public.admin_users FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can view access_codes" ON public.access_codes;
CREATE POLICY "Admins can view access_codes"
  ON public.access_codes FOR SELECT
  TO authenticated
  USING (public.can_manage_codes());

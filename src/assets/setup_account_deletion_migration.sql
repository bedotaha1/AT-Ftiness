-- Account deletion migration: lets a coach/admin permanently remove an account
-- (and ALL of its data) from the system. Idempotent.
--
-- Run this in the Supabase Dashboard SQL Editor.
--
-- Rules enforced inside the function (never trust the client):
--   * Only coaches/admins (public.users.role IN ('admin', 'coach')) can delete accounts.
--   * Nobody can delete their own account.
--
-- The function is SECURITY DEFINER so it can reach auth.users (the app only holds
-- the anon/publishable key) and remove everything that belongs to the account:
--   * files in the `checkin-photos` bucket (check-in photos + avatar)
--   * every per-user row, deleted explicitly so FKs created without
--     ON DELETE CASCADE can never block the removal
--   * finally the auth.users row itself, which cascades to public.users
--     and any remaining dependent rows (plans, normalized plan tables, ...)
--
-- Usage from the app:
--   supabase.rpc('delete_user_account', { p_user_id: '<uuid>' })

CREATE OR REPLACE FUNCTION public.delete_user_account(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_actor_role TEXT;
  v_target_role TEXT;
BEGIN
  -- 1. Caller must be a signed-in coach/admin
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT role INTO v_actor_role FROM public.users WHERE id = v_actor_id;
  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'coach') THEN
    RAISE EXCEPTION 'Only a coach or admin can delete accounts';
  END IF;

  -- 2. Target must be specified and must not be the caller's own account
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'No account specified';
  END IF;

  IF p_user_id = v_actor_id THEN
    RAISE EXCEPTION 'You cannot delete your own account';
  END IF;

  SELECT role INTO v_target_role FROM public.users WHERE id = p_user_id;
  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Account not found';
  END IF;

  -- 3. Detach shared rows that reference the account without ON DELETE CASCADE
  UPDATE public.ingredients SET created_by = NULL WHERE created_by = p_user_id;
  UPDATE public.meal_templates SET coach_id = NULL WHERE coach_id = p_user_id;
  UPDATE public.push_delivery_log SET sent_by = NULL WHERE sent_by = p_user_id;

  -- 4. Delete the user's uploaded files (check-in photos + avatar)
  DELETE FROM storage.objects
  WHERE bucket_id = 'checkin-photos'
    AND (
      name LIKE p_user_id::text || '\_%' ESCAPE '\'
      OR name LIKE p_user_id::text || '/%'
      OR name LIKE 'avatars/' || p_user_id::text || '.%'
    );

  -- 5. Remove every per-user row explicitly
  DELETE FROM public.training_logs
  WHERE session_id IN (
    SELECT id FROM public.training_sessions WHERE client_id = p_user_id
  );
  DELETE FROM public.training_sessions WHERE client_id = p_user_id;
  DELETE FROM public.exercise_logs WHERE client_id = p_user_id;
  DELETE FROM public.daily_checkins WHERE client_id = p_user_id;
  DELETE FROM public.checkins WHERE id = p_user_id;
  DELETE FROM public.messages WHERE client_id = p_user_id;
  DELETE FROM public.push_subscriptions WHERE user_id = p_user_id;
  DELETE FROM public.push_delivery_log WHERE client_id = p_user_id;
  DELETE FROM public.step_logs WHERE user_id = p_user_id;
  DELETE FROM public.plans WHERE id = p_user_id;

  -- 6. Deleting the auth user also removes public.users and anything left
  --    behind by cascades.
  DELETE FROM auth.users WHERE id = p_user_id;
END;
$$;

-- Only signed-in users may call it; the function performs its own role checks.
REVOKE EXECUTE ON FUNCTION public.delete_user_account(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.delete_user_account(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_account(UUID) TO service_role;

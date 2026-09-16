-- Execute this SQL in your Supabase SQL Editor
-- Captured from the live project 2026-08-27 (Management API). Kept in-repo
-- because the RPC was previously only documented, not versioned.

-- Leaderboard: counts each client's COMPLETED training sessions in the
-- current calendar month. SECURITY DEFINER so it bypasses RLS (the app calls
-- it via supabase.rpc('get_leaderboard')).
CREATE OR REPLACE FUNCTION public.get_leaderboard()
 RETURNS TABLE(id uuid, name text, avatar_url text, weekly_workout_goal integer, monthly_sessions bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  RETURN QUERY
  SELECT u.id, u.name, u.avatar_url, COALESCE(u.weekly_workout_goal, 3)::INTEGER,
    COUNT(ts.id)::BIGINT AS monthly_sessions
  FROM public.users u
  LEFT JOIN public.training_sessions ts
    ON ts.client_id = u.id
    AND ts.completed_at IS NOT NULL
    AND DATE_TRUNC('month', ts.completed_at) = DATE_TRUNC('month', NOW())
  WHERE u.role = 'client'
  GROUP BY u.id, u.name, u.avatar_url, u.weekly_workout_goal
  ORDER BY monthly_sessions DESC;
END;
$function$
;

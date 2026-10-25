-- Client Health (At-Risk Radar): one row per client with the raw numbers
-- the coach panel turns into risk chips + auto-nudge triggers.
-- Run after the base schema. Idempotent.

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ;

-- Numbers for every client: recent activity, subscription window, adherence.
-- Caller must be a coach/admin.
CREATE OR REPLACE FUNCTION public.get_client_health()
RETURNS TABLE (
  client_id UUID,
  name TEXT,
  email TEXT,
  whatsapp TEXT,
  avatar_url TEXT,
  days_since_checkin INT,
  days_since_workout INT,
  days_since_signin INT,
  workouts_this_week INT,
  weekly_goal INT,
  subscription_end TIMESTAMPTZ,
  membership_tier TEXT,
  snoozed_until TIMESTAMPTZ,
  avg_day_rating NUMERIC,
  recent_checkins INT,
  last_workout_date TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only a coach or admin can view client health';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    u.name,
    u.email,
    u.whatsapp,
    u.avatar_url,
    (CASE WHEN lc.last_checkin IS NULL THEN NULL
          ELSE (CURRENT_DATE - lc.last_checkin)::INT END),
    (CASE WHEN u.last_workout_date IS NULL THEN NULL
          ELSE (EXTRACT(EPOCH FROM (NOW() - u.last_workout_date)) / 86400)::INT END),
    (CASE WHEN u.last_sign_in_at IS NULL THEN NULL
          ELSE (EXTRACT(EPOCH FROM (NOW() - u.last_sign_in_at)) / 86400)::INT END),
    COALESCE(wk.workouts, 0)::INT,
    COALESCE(u.weekly_workout_goal, 3)::INT,
    u.subscription_end,
    u.membership_tier,
    u.snoozed_until,
    ad.avg_rating,
    COALESCE(ad.recent_checkins, 0)::INT,
    u.last_workout_date
  FROM public.users u
  LEFT JOIN LATERAL (
    SELECT MAX(dc.checkin_date) AS last_checkin
    FROM public.daily_checkins dc WHERE dc.client_id = u.id
  ) lc ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS workouts
    FROM public.training_sessions ts
    WHERE ts.client_id = u.id
      AND ts.completed_at IS NOT NULL
      AND ts.completed_at >= (date_trunc('week', NOW())::DATE)::TIMESTAMPTZ
  ) wk ON TRUE
  LEFT JOIN LATERAL (
    SELECT
      AVG(dc.day_rating_score) AS avg_rating,
      COUNT(*) AS recent_checkins
    FROM (
      SELECT CASE dc.day_rating
               WHEN 'great' THEN 3
               WHEN 'okay' THEN 2
               WHEN 'difficult' THEN 1
               ELSE NULL
             END AS day_rating_score
      FROM public.daily_checkins dc
      WHERE dc.client_id = u.id
        AND dc.checkin_date >= CURRENT_DATE - 13
    ) dc
  ) ad ON TRUE
  WHERE u.role = 'client';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_client_health() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_client_health() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_client_health() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_health() TO service_role;

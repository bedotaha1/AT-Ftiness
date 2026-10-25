-- Weekly Progress Report: one frozen report per client per week (Sat→Fri
-- window, delivered Saturday morning) plus a coach note. Run in the
-- Supabase Dashboard SQL Editor (or via the management API). Idempotent.

CREATE TABLE IF NOT EXISTS public.weekly_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  -- Friday, the last day of the report window (Sat 00:00 → Fri 23:59)
  week_end DATE NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::JSONB,
  coach_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT weekly_reports_client_week_unique UNIQUE (client_id, week_end)
);

ALTER TABLE public.weekly_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clients read own weekly reports" ON public.weekly_reports;
DROP POLICY IF EXISTS "Admins manage weekly reports" ON public.weekly_reports;

CREATE POLICY "Clients read own weekly reports"
ON public.weekly_reports FOR SELECT
USING (auth.uid() = client_id);

CREATE POLICY "Admins manage weekly reports"
ON public.weekly_reports FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Computes (and freezes) the weekly report for one client.
-- The caller must be the client or a coach/admin.
CREATE OR REPLACE FUNCTION public.build_weekly_report(p_client_id UUID, p_week_end DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_start DATE := p_week_end - 6;
  v_prev_start DATE := p_week_end - 13;
  v_prev_end DATE := p_week_end - 7;
  v_cached JSONB;
  v_result JSONB;
  v_goal INT;
  v_workouts INT;
  v_minutes INT;
  v_volume NUMERIC;
  v_best JSONB;
  v_checkins INT;
  v_rating_counts JSONB;
  v_nutrition_counts JSONB;
  v_training_counts JSONB;
  v_streak INT;
  v_weight_first NUMERIC;
  v_weight_last NUMERIC;
  v_weight_prev NUMERIC;
  v_measurements JSONB;
  v_photos JSONB;
  v_steps_avg NUMERIC;
  v_steps_best INT;
  v_steps_goal INT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_client_id IS NULL OR p_week_end IS NULL THEN
    RAISE EXCEPTION 'client and week_end are required';
  END IF;

  IF p_client_id <> v_actor AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  -- Frozen once computed (a coach note can still be added later)
  SELECT data INTO v_cached FROM public.weekly_reports
  WHERE client_id = p_client_id AND week_end = p_week_end;
  IF v_cached IS NOT NULL AND v_cached <> '{}'::JSONB THEN
    RETURN v_cached;
  END IF;

  SELECT COALESCE(u.weekly_workout_goal, 3) INTO v_goal
  FROM public.users u WHERE u.id = p_client_id;

  -- Training: completed sessions in the window (duration_seconds is read via
  -- to_jsonb so the function keeps working even if the column is renamed)
  SELECT
    COALESCE(COUNT(*), 0)::INT,
    COALESCE(SUM((to_jsonb(ts) ->> 'duration_seconds')::NUMERIC), 0)::INT
  INTO v_workouts, v_minutes
  FROM public.training_sessions ts
  WHERE ts.client_id = p_client_id
    AND ts.completed_at IS NOT NULL
    AND ts.completed_at >= (v_start::TIMESTAMPTZ)
    AND ts.completed_at < ((p_week_end + 1)::TIMESTAMPTZ);

  -- Volume + best lift (Epley estimated 1RM) from set logs
  -- (logged_at is cast to DATE so this works whether the column is DATE or TEXT)
  SELECT COALESCE(SUM(el.weight * el.reps), 0)::NUMERIC INTO v_volume
  FROM public.exercise_logs el
  WHERE el.client_id = p_client_id
    AND el.logged_at::DATE >= v_start
    AND el.logged_at::DATE <= p_week_end;

  SELECT jsonb_build_object(
    'exercise_id', el.exercise_id,
    'weight', el.weight,
    'reps', el.reps,
    'unit', COALESCE(el.unit, 'kg')
  ) INTO v_best
  FROM public.exercise_logs el
  WHERE el.client_id = p_client_id
    AND el.logged_at::DATE >= v_start
    AND el.logged_at::DATE <= p_week_end
    AND el.weight IS NOT NULL AND el.reps IS NOT NULL
  ORDER BY (el.weight * (1 + el.reps / 30.0)) DESC
  LIMIT 1;

  -- Daily check-ins
  SELECT COALESCE(COUNT(*), 0)::INT INTO v_checkins
  FROM public.daily_checkins dc
  WHERE dc.client_id = p_client_id
    AND dc.checkin_date >= v_start
    AND dc.checkin_date <= p_week_end;

  SELECT COALESCE(jsonb_object_agg(day_rating, cnt), '{}'::JSONB) INTO v_rating_counts
  FROM (SELECT dc.day_rating, COUNT(*)::INT AS cnt
        FROM public.daily_checkins dc
        WHERE dc.client_id = p_client_id
          AND dc.checkin_date >= v_start AND dc.checkin_date <= p_week_end
        GROUP BY dc.day_rating) t;

  SELECT COALESCE(jsonb_object_agg(nutrition_adherence, cnt), '{}'::JSONB) INTO v_nutrition_counts
  FROM (SELECT dc.nutrition_adherence, COUNT(*)::INT AS cnt
        FROM public.daily_checkins dc
        WHERE dc.client_id = p_client_id
          AND dc.checkin_date >= v_start AND dc.checkin_date <= p_week_end
        GROUP BY dc.nutrition_adherence) t;

  SELECT COALESCE(jsonb_object_agg(training_adherence, cnt), '{}'::JSONB) INTO v_training_counts
  FROM (SELECT dc.training_adherence, COUNT(*)::INT AS cnt
        FROM public.daily_checkins dc
        WHERE dc.client_id = p_client_id
          AND dc.checkin_date >= v_start AND dc.checkin_date <= p_week_end
        GROUP BY dc.training_adherence) t;

  -- Streak of consecutive check-in days ending on week_end (or week_end-1
  -- when that day is not submitted yet)
  WITH RECURSIVE base AS (
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM public.daily_checkins dc
                   WHERE dc.client_id = p_client_id AND dc.checkin_date = p_week_end)
      THEN p_week_end
      ELSE p_week_end - 1
    END AS d
  ), walk AS (
    SELECT d FROM base
    WHERE EXISTS (SELECT 1 FROM public.daily_checkins dc
                  WHERE dc.client_id = p_client_id AND dc.checkin_date = base.d)
    UNION ALL
    SELECT w.d - 1
    FROM walk w
    WHERE EXISTS (SELECT 1 FROM public.daily_checkins dc
                  WHERE dc.client_id = p_client_id AND dc.checkin_date = w.d - 1)
  )
  SELECT COALESCE(COUNT(*), 0)::INT INTO v_streak FROM walk;

  -- Body metrics from the photo check-ins (checkins.entries JSONB array)
  WITH ent AS (
    SELECT
      (e.value ->> 'date')::TIMESTAMPTZ AS entry_date,
      (e.value ->> 'weight')::NUMERIC AS weight,
      e.value -> 'measurements' AS measurements,
      e.value -> 'photos' AS photos
    FROM public.checkins c,
         jsonb_array_elements(COALESCE(c.entries, '[]'::JSONB)) AS e(value)
    WHERE c.id = p_client_id
      AND (e.value ->> 'date') IS NOT NULL
  ),
  win AS (SELECT * FROM ent WHERE entry_date >= v_start::TIMESTAMPTZ
                              AND entry_date < ((p_week_end + 1)::TIMESTAMPTZ))
  SELECT
    (SELECT weight FROM win ORDER BY entry_date ASC LIMIT 1),
    (SELECT weight FROM win ORDER BY entry_date DESC LIMIT 1),
    (SELECT weight FROM ent WHERE entry_date < (v_start::TIMESTAMPTZ)
     ORDER BY entry_date DESC LIMIT 1),
    (SELECT jsonb_build_object(
        'chest', jsonb_build_object(
          'start', (SELECT (measurements ->> 'chest')::NUMERIC FROM win ORDER BY entry_date ASC LIMIT 1),
          'end',   (SELECT (measurements ->> 'chest')::NUMERIC FROM win ORDER BY entry_date DESC LIMIT 1)),
        'waist', jsonb_build_object(
          'start', (SELECT (measurements ->> 'waist')::NUMERIC FROM win ORDER BY entry_date ASC LIMIT 1),
          'end',   (SELECT (measurements ->> 'waist')::NUMERIC FROM win ORDER BY entry_date DESC LIMIT 1)),
        'hips', jsonb_build_object(
          'start', (SELECT (measurements ->> 'hips')::NUMERIC FROM win ORDER BY entry_date ASC LIMIT 1),
          'end',   (SELECT (measurements ->> 'hips')::NUMERIC FROM win ORDER BY entry_date DESC LIMIT 1)),
        'arms', jsonb_build_object(
          'start', (SELECT (measurements ->> 'arms')::NUMERIC FROM win ORDER BY entry_date ASC LIMIT 1),
          'end',   (SELECT (measurements ->> 'arms')::NUMERIC FROM win ORDER BY entry_date DESC LIMIT 1)),
        'thighs', jsonb_build_object(
          'start', (SELECT (measurements ->> 'thighs')::NUMERIC FROM win ORDER BY entry_date ASC LIMIT 1),
          'end',   (SELECT (measurements ->> 'thighs')::NUMERIC FROM win ORDER BY entry_date DESC LIMIT 1))
    )),
    (SELECT jsonb_build_object(
        'current', jsonb_build_object(
          'date', to_char(ent.entry_date, 'YYYY-MM-DD'),
          'photos', ent.photos),
        'previous', prev.prev_photos)
     FROM ent
     LEFT JOIN LATERAL (
       SELECT e2.photos AS prev_photos
       FROM ent e2
       WHERE e2.entry_date < ent.entry_date
       ORDER BY e2.entry_date DESC
       LIMIT 1
     ) prev ON TRUE
     ORDER BY ent.entry_date DESC
     LIMIT 1)
  INTO v_weight_first, v_weight_last, v_weight_prev, v_measurements, v_photos;

  -- Steps
  SELECT
    COALESCE(AVG(sl.step_count), 0)::NUMERIC,
    COALESCE(MAX(sl.step_count), 0)::INT,
    COALESCE(MAX(sl.goal_target), 8000)::INT
  INTO v_steps_avg, v_steps_best, v_steps_goal
  FROM public.step_logs sl
  WHERE sl.user_id = p_client_id
    AND sl.log_date >= v_start
    AND sl.log_date <= p_week_end;

  v_result := jsonb_build_object(
    'week_start', v_start::TEXT,
    'week_end', p_week_end::TEXT,
    'workouts', jsonb_build_object(
      'done', v_workouts,
      'goal', v_goal,
      'minutes', v_minutes,
      'volume', v_volume,
      'best_lift', v_best),
    'checkins', jsonb_build_object(
      'submitted', v_checkins,
      'streak', v_streak,
      'day_ratings', v_rating_counts,
      'nutrition', v_nutrition_counts,
      'training', v_training_counts),
    'body', jsonb_build_object(
      'weight_first', v_weight_first,
      'weight_last', v_weight_last,
      'weight_prev_week', v_weight_prev,
      'weight_change', CASE
        WHEN v_weight_last IS NOT NULL AND v_weight_prev IS NOT NULL
        THEN v_weight_last - v_weight_prev
        WHEN v_weight_last IS NOT NULL AND v_weight_first IS NOT NULL
        THEN v_weight_last - v_weight_first
        ELSE NULL END,
      'measurements', v_measurements,
      'photos', v_photos),
    'steps', jsonb_build_object(
      'avg', ROUND(v_steps_avg),
      'best', v_steps_best,
      'goal', v_steps_goal),
    'generated_at', NOW()::TEXT
  );

  INSERT INTO public.weekly_reports AS wr (client_id, week_end, data, updated_at)
  VALUES (p_client_id, p_week_end, v_result, NOW())
  ON CONFLICT (client_id, week_end)
  DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
  WHERE wr.data = '{}'::JSONB;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.build_weekly_report(UUID, DATE) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.build_weekly_report(UUID, DATE) FROM anon;
GRANT EXECUTE ON FUNCTION public.build_weekly_report(UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.build_weekly_report(UUID, DATE) TO service_role;

-- Meal check-in persistence: stores the client's per-item check-offs and
-- meal completion status so they survive navigation, refresh and relogin
-- (they were previously ephemeral React state, wiped whenever the tab
-- unmounted). One row per client per day = built-in adherence history.
-- Run in the Supabase Dashboard SQL Editor. Idempotent.

CREATE TABLE IF NOT EXISTS public.meal_checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  -- { "checked": { "mealId|itemId": true }, "mealStatus": { "mealId": "completed"|"skipped" } }
  data JSONB NOT NULL DEFAULT '{}'::JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT meal_checkins_client_date_unique UNIQUE (client_id, log_date)
);

ALTER TABLE public.meal_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clients manage own meal check-ins" ON public.meal_checkins;
DROP POLICY IF EXISTS "Admins read meal check-ins" ON public.meal_checkins;

CREATE POLICY "Clients manage own meal check-ins"
ON public.meal_checkins FOR ALL
USING (auth.uid() = client_id)
WITH CHECK (auth.uid() = client_id);

CREATE POLICY "Admins read meal check-ins"
ON public.meal_checkins FOR SELECT
USING (public.is_admin());

CREATE INDEX IF NOT EXISTS meal_checkins_client_date_idx
  ON public.meal_checkins (client_id, log_date);

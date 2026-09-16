-- Full normalization of plans JSONB into relational child tables.
-- Applied live 2026-08-27. Idempotent (CREATE IF NOT EXISTS / OR REPLACE).
--
-- Model (nutrition):  plans → nutrition_plans → nutrition_days → meals → meal_items → ingredients
-- Model (workout):    plans → workout_plans → workout_days → workout_exercises → exercise_sets → exercises
--
-- Reads: app reconstructs the exact JSONB blobs the UI expects from these
-- tables (src/planStore.js). Writes: all mutations go through the
-- SECURITY DEFINER save_*_plan_data functions below, which perform an
-- ownership check and rewrite the child rows from the incoming blob.

-- ───────────────────────────────────────────────────────────────
-- 1. Exercise reference library
-- ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  target_muscle_group TEXT,
  equipment_needed TEXT,
  video_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ───────────────────────────────────────────────────────────────
-- 2. Nutrition subsystem
-- ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.nutrition_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nutrition_plan_id UUID NOT NULL REFERENCES public.nutrition_plans(id) ON DELETE CASCADE,
  day_of_week TEXT NOT NULL,            -- app day codes: everyday | mon..sun
  order_index INT NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- NOTE: `meals` and `meal_ingredients` pre-existed as empty, unused remnants of
-- an abandoned refactor (verified 0 rows, unreferenced by app code). They are
-- dropped here so `meals` can be rebuilt with the normalized FK (nutrition_day_id).
DROP TABLE IF EXISTS public.meal_ingredients;
DROP TABLE IF EXISTS public.meals;

CREATE TABLE IF NOT EXISTS public.meals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nutrition_day_id UUID NOT NULL REFERENCES public.nutrition_days(id) ON DELETE CASCADE,
  ref_id TEXT,                          -- stable app blob meal id (round-trip)
  name TEXT NOT NULL,
  time TEXT,
  notes TEXT,
  macros TEXT,
  calories NUMERIC,
  protein NUMERIC,
  carbs NUMERIC,
  fat NUMERIC,
  order_index INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.meal_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_id UUID NOT NULL REFERENCES public.meals(id) ON DELETE CASCADE,
  ref_id TEXT,                          -- stable app blob item id (round-trip)
  ingredient_id TEXT,                   -- app ingredient reference (TEXT, not FK: legacy
                                        -- blobs can reference ingredients since re-seeded)
  custom_name TEXT,                     -- fallback name if not a library ingredient
  amount_in_grams NUMERIC(6,2) NOT NULL DEFAULT 0,
  calories NUMERIC,
  protein NUMERIC,
  carbs NUMERIC,
  fat NUMERIC,
  custom_swaps JSONB DEFAULT '[]'::jsonb,
  order_index INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ───────────────────────────────────────────────────────────────
-- 3. Workout subsystem
-- ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.workout_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_plan_id UUID NOT NULL REFERENCES public.workout_plans(id) ON DELETE CASCADE,
  ref_id TEXT,                          -- block id (round-trip)
  day_name TEXT,
  day_of_week TEXT,                     -- sat..fri | w1_* | w2_* | dayN | TMP
  split_name TEXT,
  is_block BOOLEAN DEFAULT true,
  order_index INT NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.workout_exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_day_id UUID NOT NULL REFERENCES public.workout_days(id) ON DELETE CASCADE,
  ref_id TEXT,                          -- exercise id (round-trip; referenced by exercise_logs.exercise_id)
  exercise_id UUID REFERENCES public.exercises(id) ON DELETE SET NULL,
  session_type TEXT,                    -- main_session | dynamic_stretches | static_stretches | mobility | flexibility
  session_ref_id TEXT,                  -- session id (round-trip)
  custom_exercise_name TEXT,
  sets TEXT,
  reps TEXT,
  rir TEXT,
  rest_seconds INT,
  video_url TEXT,
  notes TEXT,
  is_individual BOOLEAN DEFAULT false,
  split_id TEXT,
  order_index INT NOT NULL DEFAULT 1,
  session_order_index INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.exercise_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_exercise_id UUID NOT NULL REFERENCES public.workout_exercises(id) ON DELETE CASCADE,
  set_number INT NOT NULL,
  target_reps TEXT,                     -- e.g. '8-10' or '12'
  target_rpe NUMERIC(3,1),              -- e.g. 8.5
  tempo TEXT,                           -- e.g. '3-0-1-0'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- plan_name round-trip field on the nutrition header
ALTER TABLE public.nutrition_plans ADD COLUMN IF NOT EXISTS plan_name TEXT;

-- ───────────────────────────────────────────────────────────────
-- 4. SECURITY DEFINER write functions (single mutation point)
-- ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.save_nutrition_plan_data(p_plan_id UUID, p_diet JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_client   UUID;
  v_day_key  TEXT;
  v_meals    JSONB;
  v_meal     JSONB;
  v_item     JSONB;
  v_day_id   UUID;
  v_meal_id  UUID;
  v_meal_idx INT;
  v_item_idx INT;
  v_day_idx  INT;
  v_name     TEXT;
BEGIN
  IF p_plan_id IS NULL OR p_diet IS NULL THEN RETURN; END IF;

  -- tolerate legacy flat array
  IF jsonb_typeof(p_diet) = 'array' THEN
    p_diet := jsonb_build_object('everyday', p_diet);
  END IF;

  SELECT client_id INTO v_client FROM public.nutrition_plans WHERE id = p_plan_id;
  IF v_client IS NULL THEN
    RAISE EXCEPTION 'nutrition_plan % not found', p_plan_id;
  END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.is_admin() OR v_client = auth.uid()) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  DELETE FROM public.nutrition_days WHERE nutrition_plan_id = p_plan_id;

  v_day_idx := 0;
  FOR v_day_key, v_meals IN SELECT * FROM jsonb_each(p_diet) LOOP
    IF v_day_key = 'planName' OR jsonb_typeof(v_meals) <> 'array' THEN CONTINUE; END IF;

    INSERT INTO public.nutrition_days (nutrition_plan_id, day_of_week, order_index)
    VALUES (p_plan_id, v_day_key, v_day_idx) RETURNING id INTO v_day_id;
    v_day_idx := v_day_idx + 1;

    v_meal_idx := 0;
    FOR v_meal IN SELECT * FROM jsonb_array_elements(v_meals) LOOP
      INSERT INTO public.meals (nutrition_day_id, ref_id, name, time, notes, macros,
        calories, protein, carbs, fat, order_index)
      VALUES (v_day_id, v_meal ->> 'id', v_meal ->> 'name', v_meal ->> 'time', v_meal ->> 'notes', v_meal ->> 'macros',
        NULLIF(v_meal ->> 'calories', '')::NUMERIC,
        NULLIF(v_meal ->> 'protein', '')::NUMERIC,
        NULLIF(v_meal ->> 'carbs', '')::NUMERIC,
        NULLIF(v_meal ->> 'fat', '')::NUMERIC,
        v_meal_idx)
      RETURNING id INTO v_meal_id;
      v_meal_idx := v_meal_idx + 1;

      v_item_idx := 0;
      IF jsonb_typeof(v_meal -> 'items') = 'array' THEN
        FOR v_item IN SELECT * FROM jsonb_array_elements(v_meal -> 'items') LOOP
          INSERT INTO public.meal_items (meal_id, ref_id, ingredient_id, custom_name, amount_in_grams,
            calories, protein, carbs, fat, custom_swaps, order_index)
          VALUES (v_meal_id, v_item ->> 'id',
            NULLIF(v_item ->> 'ingredient_id', '')::UUID,
            v_item ->> 'item',
            COALESCE(NULLIF(v_item ->> 'grams', '')::NUMERIC, 0),
            NULLIF(v_item ->> 'calories', '')::NUMERIC,
            NULLIF(v_item ->> 'protein', '')::NUMERIC,
            NULLIF(v_item ->> 'carbs', '')::NUMERIC,
            NULLIF(v_item ->> 'fat', '')::NUMERIC,
            v_item -> 'custom_swaps',
            v_item_idx);
          v_item_idx := v_item_idx + 1;
        END LOOP;
      END IF;
    END LOOP;
  END LOOP;

  v_name := p_diet ->> 'planName';
  IF v_name IS NULL OR v_name = '' THEN v_name := 'Diet Plan'; END IF;

  UPDATE public.nutrition_plans
  SET name = v_name, plan_name = p_diet ->> 'planName', content = p_diet, updated_at = NOW()
  WHERE id = p_plan_id;
END $$;

CREATE OR REPLACE FUNCTION public.save_workout_plan_data(p_plan_id UUID, p_training JSONB, p_active_split_id TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_client   UUID;
  v_block    JSONB;
  v_session  JSONB;
  v_ex       JSONB;
  v_day_id   UUID;
  v_lib_id   UUID;
  v_block_idx INT;
  v_sess_idx INT;
  v_ex_idx   INT;
  v_sess_ref TEXT;
  v_sess_type TEXT;
BEGIN
  IF p_plan_id IS NULL OR p_training IS NULL THEN RETURN; END IF;

  SELECT client_id INTO v_client FROM public.workout_plans WHERE id = p_plan_id;
  IF v_client IS NULL THEN
    RAISE EXCEPTION 'workout_plan % not found', p_plan_id;
  END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.is_admin() OR v_client = auth.uid()) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  DELETE FROM public.workout_days WHERE workout_plan_id = p_plan_id;

  IF jsonb_typeof(p_training) = 'array' THEN
    v_block_idx := 0;
    FOR v_block IN SELECT * FROM jsonb_array_elements(p_training) LOOP
      INSERT INTO public.workout_days (workout_plan_id, ref_id, day_name, day_of_week, split_name, is_block, order_index)
      VALUES (p_plan_id, v_block ->> 'id', v_block ->> 'name', v_block ->> 'dayOfWeek', v_block ->> 'splitName',
        COALESCE((v_block ->> 'isBlock')::BOOLEAN, true), v_block_idx)
      RETURNING id INTO v_day_id;
      v_block_idx := v_block_idx + 1;

      v_sess_idx := 0;
      IF jsonb_typeof(v_block -> 'days') = 'array' THEN
        FOR v_session IN SELECT * FROM jsonb_array_elements(v_block -> 'days') LOOP
          v_sess_ref := v_session ->> 'id';
          v_sess_type := v_session ->> 'sessionType';
          v_ex_idx := 0;
          IF jsonb_typeof(v_session -> 'exercises') = 'array' THEN
            FOR v_ex IN SELECT * FROM jsonb_array_elements(v_session -> 'exercises') LOOP
              SELECT id INTO v_lib_id FROM public.exercises WHERE name = (v_ex ->> 'name') LIMIT 1;
              INSERT INTO public.workout_exercises (workout_day_id, ref_id, exercise_id, session_type, session_ref_id,
                custom_exercise_name, sets, reps, rir, rest_seconds, video_url, notes, is_individual, split_id,
                order_index, session_order_index)
              VALUES (v_day_id, v_ex ->> 'id', v_lib_id, v_sess_type, v_sess_ref,
                v_ex ->> 'name', v_ex ->> 'sets', v_ex ->> 'reps', v_ex ->> 'rir',
                NULLIF(v_ex ->> 'restTime', '')::INT,
                v_ex ->> 'videoUrl', v_ex ->> 'notes',
                COALESCE((v_ex ->> 'isIndividual')::BOOLEAN, false),
                v_ex ->> 'splitId', v_ex_idx, v_sess_idx);
              v_ex_idx := v_ex_idx + 1;
            END LOOP;
          END IF;
          v_sess_idx := v_sess_idx + 1;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.workout_plans
  SET active_split_id = p_active_split_id, content = p_training, updated_at = NOW()
  WHERE id = p_plan_id;
END $$;

-- ───────────────────────────────────────────────────────────────
-- 5. RLS
--    Child tables: SELECT scoped to the owning client (or admin).
--    Writes happen only via the SECURITY DEFINER functions above, so no
--    INSERT/UPDATE/DELETE policies are needed on the child tables.
-- ───────────────────────────────────────────────────────────────
ALTER TABLE public.nutrition_days ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "view own nutrition days" ON public.nutrition_days;
CREATE POLICY "view own nutrition days" ON public.nutrition_days FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.nutrition_plans np
    WHERE np.id = nutrition_plan_id AND np.client_id = auth.uid()));

ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "view own meals" ON public.meals;
CREATE POLICY "view own meals" ON public.meals FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.nutrition_days nd
    JOIN public.nutrition_plans np ON np.id = nd.nutrition_plan_id
    WHERE nd.id = nutrition_day_id AND np.client_id = auth.uid()));

ALTER TABLE public.meal_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "view own meal items" ON public.meal_items;
CREATE POLICY "view own meal items" ON public.meal_items FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.meals m
    JOIN public.nutrition_days nd ON nd.id = m.nutrition_day_id
    JOIN public.nutrition_plans np ON np.id = nd.nutrition_plan_id
    WHERE m.id = meal_id AND np.client_id = auth.uid()));

ALTER TABLE public.workout_days ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "view own workout days" ON public.workout_days;
CREATE POLICY "view own workout days" ON public.workout_days FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.workout_plans wp
    WHERE wp.id = workout_plan_id AND wp.client_id = auth.uid()));

ALTER TABLE public.workout_exercises ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "view own workout exercises" ON public.workout_exercises;
CREATE POLICY "view own workout exercises" ON public.workout_exercises FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.workout_days wd
    JOIN public.workout_plans wp ON wp.id = wd.workout_plan_id
    WHERE wd.id = workout_day_id AND wp.client_id = auth.uid()));

ALTER TABLE public.exercise_sets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "view own exercise sets" ON public.exercise_sets;
CREATE POLICY "view own exercise sets" ON public.exercise_sets FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.workout_exercises we
    JOIN public.workout_days wd ON wd.id = we.workout_day_id
    JOIN public.workout_plans wp ON wp.id = wd.workout_plan_id
    WHERE we.id = workout_exercise_id AND wp.client_id = auth.uid()));

ALTER TABLE public.exercises ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anyone reads exercises" ON public.exercises;
CREATE POLICY "anyone reads exercises" ON public.exercises FOR SELECT USING (true);

-- ───────────────────────────────────────────────────────────────
-- 6. Grants
-- ───────────────────────────────────────────────────────────────
GRANT SELECT ON public.nutrition_days, public.meals, public.meal_items,
  public.workout_days, public.workout_exercises, public.exercise_sets, public.exercises
  TO authenticated;
GRANT ALL ON public.nutrition_days, public.meals, public.meal_items,
  public.workout_days, public.workout_exercises, public.exercise_sets, public.exercises
  TO service_role;

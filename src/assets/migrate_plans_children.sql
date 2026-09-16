-- ETL: populate the normalized child tables from the JSONB content currently
-- stored on nutrition_plans.content / workout_plans.content (which in turn were
-- migrated from the legacy plans.diet / plans.training columns).
-- Applied live 2026-08-27. Idempotent: re-running rewrites the same rows from
-- the same source blobs. Non-destructive to source content.
DO $$
DECLARE r RECORD;
BEGIN
  -- Nutrition
  FOR r IN SELECT id, content FROM public.nutrition_plans
           WHERE content IS NOT NULL AND content <> '{}'::jsonb LOOP
    PERFORM public.save_nutrition_plan_data(r.id, r.content);
  END LOOP;

  -- Workout
  FOR r IN SELECT id, content, active_split_id FROM public.workout_plans
           WHERE content IS NOT NULL AND content <> '[]'::jsonb LOOP
    PERFORM public.save_workout_plan_data(r.id, r.content, r.active_split_id);
  END LOOP;

  -- Populate the exercise reference library from the distinct workout exercises
  INSERT INTO public.exercises (name, video_url)
  SELECT DISTINCT custom_exercise_name, video_url FROM public.workout_exercises
  WHERE custom_exercise_name IS NOT NULL AND custom_exercise_name <> ''
  ON CONFLICT (name) DO NOTHING;

  -- Link workout exercises to library rows by name
  UPDATE public.workout_exercises we
  SET exercise_id = e.id
  FROM public.exercises e
  WHERE we.custom_exercise_name = e.name AND we.exercise_id IS NULL;
END $$;

-- Data migration: copy plans.diet / plans.training (JSONB) into
-- nutrition_plans / workout_plans and link back via the new FK columns.
-- Applied live 2026-08-27. IDEMPOTENT + non-destructive:
--   * Only rows without an existing link are processed.
--   * Legacy plans.diet / plans.training are left untouched (deprecated).
--   * Empty ([] / {}) blobs are skipped (no empty plan rows created).
DO $$
DECLARE
  r   RECORD;
  np_id UUID;
  wp_id UUID;
BEGIN
  FOR r IN SELECT id, diet, training, active_split_id,
                  nutrition_plan_id, workout_plan_id
           FROM public.plans
  LOOP
    -- Diet → nutrition_plans
    IF r.nutrition_plan_id IS NULL
       AND r.diet IS NOT NULL
       AND r.diet <> '[]'::jsonb
       AND r.diet <> '{}'::jsonb THEN
      INSERT INTO public.nutrition_plans (client_id, name, content, is_active, created_at, updated_at)
      VALUES (r.id, 'Diet Plan', r.diet, true, NOW(), NOW())
      RETURNING id INTO np_id;
      UPDATE public.plans SET nutrition_plan_id = np_id WHERE id = r.id;
    END IF;

    -- Training → workout_plans
    IF r.workout_plan_id IS NULL
       AND r.training IS NOT NULL
       AND r.training <> '[]'::jsonb THEN
      INSERT INTO public.workout_plans (client_id, name, content, active_split_id, created_at, updated_at)
      VALUES (r.id, 'Workout Plan', r.training, r.active_split_id, NOW(), NOW())
      RETURNING id INTO wp_id;
      UPDATE public.plans SET workout_plan_id = wp_id WHERE id = r.id;
    END IF;
  END LOOP;
END $$;

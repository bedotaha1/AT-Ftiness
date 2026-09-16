-- plans JSONB → relational migration (schema changes)
-- Applied live 2026-08-27. Idempotent.
-- New data flow:
--   plans.nutrition_plan_id → nutrition_plans.content  (was plans.diet)
--   plans.workout_plan_id   → workout_plans.content    (was plans.training)
-- Legacy plans.diet / plans.training columns are KEPT (deprecated) until
-- manual validation completes.

-- 1. nutrition_plans: add JSONB content + timestamps + unique client linkage
ALTER TABLE public.nutrition_plans ADD COLUMN IF NOT EXISTS content JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.nutrition_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.nutrition_plans ADD CONSTRAINT IF NOT EXISTS nutrition_plans_client_id_key UNIQUE (client_id);

-- 2. workout_plans: new table mirroring nutrition_plans for training data
CREATE TABLE IF NOT EXISTS public.workout_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT DEFAULT 'Workout Plan',
  content JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_split_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT workout_plans_client_id_key UNIQUE (client_id)
);

-- 3. plans: link columns to the new tables
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS nutrition_plan_id UUID REFERENCES public.nutrition_plans(id) ON DELETE SET NULL;
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS workout_plan_id UUID REFERENCES public.workout_plans(id) ON DELETE SET NULL;

-- 4. RLS: nutrition_plans (clients select/insert/update own; admins manage all)
ALTER TABLE public.nutrition_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Clients view own nutrition plans" ON public.nutrition_plans;
CREATE POLICY "Clients view own nutrition plans"
  ON public.nutrition_plans FOR SELECT
  USING (auth.uid() = client_id OR public.is_admin());
DROP POLICY IF EXISTS "Admins manage nutrition plans" ON public.nutrition_plans;
CREATE POLICY "Admins manage nutrition plans"
  ON public.nutrition_plans FOR ALL
  USING (public.is_admin());
DROP POLICY IF EXISTS "Clients insert own nutrition plans" ON public.nutrition_plans;
CREATE POLICY "Clients insert own nutrition plans"
  ON public.nutrition_plans FOR INSERT
  WITH CHECK (auth.uid() = client_id OR public.is_admin());
DROP POLICY IF EXISTS "Clients update own nutrition plans" ON public.nutrition_plans;
CREATE POLICY "Clients update own nutrition plans"
  ON public.nutrition_plans FOR UPDATE
  USING (auth.uid() = client_id OR public.is_admin());

-- 5. RLS: workout_plans
ALTER TABLE public.workout_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Clients view own workout plans" ON public.workout_plans;
CREATE POLICY "Clients view own workout plans"
  ON public.workout_plans FOR SELECT
  USING (auth.uid() = client_id OR public.is_admin());
DROP POLICY IF EXISTS "Admins manage workout plans" ON public.workout_plans;
CREATE POLICY "Admins manage workout plans"
  ON public.workout_plans FOR ALL
  USING (public.is_admin());
DROP POLICY IF EXISTS "Clients insert own workout plans" ON public.workout_plans;
CREATE POLICY "Clients insert own workout plans"
  ON public.workout_plans FOR INSERT
  WITH CHECK (auth.uid() = client_id OR public.is_admin());
DROP POLICY IF EXISTS "Clients update own workout plans" ON public.workout_plans;
CREATE POLICY "Clients update own workout plans"
  ON public.workout_plans FOR UPDATE
  USING (auth.uid() = client_id OR public.is_admin());

-- 6. Grants
GRANT ALL ON public.nutrition_plans TO authenticated, service_role;
GRANT ALL ON public.workout_plans TO authenticated, service_role;

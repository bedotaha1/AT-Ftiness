-- Step tracking migration: deprecate users.steps_history (JSONB) in favor of
-- the normalized step_logs table. Applied live 2026-08-27. Idempotent.

-- step_logs table reference (already exists):
--   id UUID PK DEFAULT gen_random_uuid()
--   user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE
--   log_date DATE NOT NULL
--   step_count INT NOT NULL CHECK (step_count >= 0)
--   goal_target INT CHECK (goal_target > 0)
--   is_goal_met BOOLEAN GENERATED ALWAYS AS (step_count >= goal_target) STORED
--   created_at, updated_at TIMESTAMPTZ
--   CONSTRAINT unique_user_daily_steps UNIQUE (user_id, log_date)
-- RLS: "Users can manage own step logs" (auth.uid() = user_id)

-- 1. Backfill a default goal on legacy rows imported without one (verified all
--    existing rows have goal_target IS NULL).
UPDATE public.step_logs SET goal_target = 8000 WHERE goal_target IS NULL;

-- 2. Default the goal for future inserts/upserts from the app.
ALTER TABLE public.step_logs ALTER COLUMN goal_target SET DEFAULT 8000;

-- 3. Drop the legacy column (data verified already migrated to step_logs for
--    every user that had steps_history populated).
ALTER TABLE public.users DROP COLUMN IF EXISTS steps_history;

-- Execute this SQL in your Supabase SQL Editor

-- 1. Track completed training sessions
CREATE TABLE IF NOT EXISTS public.training_sessions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  client_id UUID REFERENCES public.users(id),
  day_of_week TEXT NOT NULL,
  duration_seconds INTEGER DEFAULT 0,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- 2. Track individual set logs within a session
CREATE TABLE IF NOT EXISTS public.training_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  session_id UUID REFERENCES public.training_sessions(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL,
  set_index INTEGER NOT NULL,
  weight NUMERIC NOT NULL,
  reps INTEGER NOT NULL,
  logged_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Explicit Grants (Required if creating via SQL Editor to avoid 403s!)
GRANT ALL ON TABLE public.training_sessions TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.training_logs TO anon, authenticated, service_role;

-- 4. Enable RLS
ALTER TABLE public.training_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_logs ENABLE ROW LEVEL SECURITY;

-- 5. Add RLS policies (Allowing all operations for testing/development)
DROP POLICY IF EXISTS "Enable ALL for training_sessions" ON public.training_sessions;
CREATE POLICY "Enable ALL for training_sessions" 
ON public.training_sessions 
FOR ALL TO public 
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Enable ALL for training_logs" ON public.training_logs;
CREATE POLICY "Enable ALL for training_logs" 
ON public.training_logs 
FOR ALL TO public 
USING (true) WITH CHECK (true);

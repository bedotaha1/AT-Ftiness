ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS last_sign_in_at TIMESTAMPTZ;

UPDATE public.users
SET last_sign_in_at = COALESCE(last_sign_in_at, created_at)
WHERE last_sign_in_at IS NULL;

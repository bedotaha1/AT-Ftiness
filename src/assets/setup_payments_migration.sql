-- Payments (manual approval flow): clients submit a payment proof, the
-- coach approves with one click which extends the subscription.
-- Run after the base schema. Idempotent.

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,              -- '1M' | '2M' | '3M' | '6M' | '1Y'
  months INTEGER NOT NULL,
  amount_egp NUMERIC(10,2),
  proof_url TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved' | 'rejected'
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payments_status_check CHECK (status IN ('pending', 'approved', 'rejected'))
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clients read own payments" ON public.payments;
DROP POLICY IF EXISTS "Clients submit pending payments" ON public.payments;
DROP POLICY IF EXISTS "Admins manage payments" ON public.payments;

CREATE POLICY "Clients read own payments"
ON public.payments FOR SELECT
USING (auth.uid() = client_id OR public.is_admin());

-- Clients can only ever submit rows as 'pending' - the coach approves.
CREATE POLICY "Clients submit pending payments"
ON public.payments FOR INSERT
WITH CHECK (auth.uid() = client_id AND status = 'pending');

CREATE POLICY "Admins manage payments"
ON public.payments FOR UPDATE
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE INDEX IF NOT EXISTS payments_client_idx ON public.payments (client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_status_idx ON public.payments (status);

-- Payment settings (prices + transfer instructions) live in the system table
INSERT INTO public.system (id, data)
VALUES ('payment_settings', '{"payment": {
  "currency": "EGP",
  "tiers": [
    {"id": "1M", "months": 1, "price": 0, "label": "1 Month"},
    {"id": "2M", "months": 2, "price": 0, "label": "2 Months"},
    {"id": "3M", "months": 3, "price": 0, "label": "3 Months"},
    {"id": "6M", "months": 6, "price": 0, "label": "6 Months"},
    {"id": "1Y", "months": 12, "price": 0, "label": "1 Year"}
  ],
  "instructions": "InstaPay: YOUR-ID\nVodafone Cash: 01XXXXXXXXX\nBank transfer: BANK - IBAN",
  "note": "After transferring, upload the payment screenshot below and your coach will activate your subscription."
}}')
ON CONFLICT (id) DO NOTHING;

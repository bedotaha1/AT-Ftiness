-- push_delivery_log.kind originally allowed only ('manual', 'daily_checkin').
-- Extend it for the newer notification kinds: the coach's test sends, weekly
-- progress reports, and the automatic client nudges + coach digest.
-- Idempotent.

ALTER TABLE public.push_delivery_log DROP CONSTRAINT IF EXISTS push_delivery_log_kind_check;
ALTER TABLE public.push_delivery_log ADD CONSTRAINT push_delivery_log_kind_check
  CHECK (kind IN (
    'manual',
    'test',
    'daily_checkin',
    'weekly_report',
    'nudge_workout',
    'nudge_expiry',
    'nudge_digest'
  ));

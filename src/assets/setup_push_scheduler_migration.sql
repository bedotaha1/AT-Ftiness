-- Scheduled daily check-in push reminder.
-- Run after setup_push_notifications_migration.sql. Idempotent.
-- The private config row is inserted separately so the cron secret is never
-- committed to the repository.

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

create table if not exists public.push_cron_config (
  id boolean primary key default true check (id),
  function_url text not null,
  cron_secret text not null,
  updated_at timestamp with time zone not null default now()
);

alter table public.push_cron_config enable row level security;
revoke all on table public.push_cron_config from anon;
revoke all on table public.push_cron_config from authenticated;

create or replace function public.run_daily_push()
returns bigint
language plpgsql
security definer
set search_path = public, net, extensions
as $$
declare
  v_url text;
  v_secret text;
  v_request bigint;
begin
  select function_url, cron_secret
    into v_url, v_secret
    from public.push_cron_config
   where id = true;

  if v_url is null or v_secret is null then
    raise exception 'push_cron_config is not configured';
  end if;

  v_request := net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := '{"mode":"scheduled"}'::jsonb,
    timeout_milliseconds := 15000
  );

  return v_request;
end;
$$;

revoke all on function public.run_daily_push() from public;
revoke all on function public.run_daily_push() from anon;
revoke all on function public.run_daily_push() from authenticated;
grant execute on function public.run_daily_push() to service_role;

do $$
begin
  perform cron.unschedule('daily-checkin-push');
exception
  when others then null;
end;
$$;

-- NOTE: the job runs every minute on purpose. The Edge Function compares the
-- configured reminder time with the current time in the coach's timezone and
-- only sends once the time has been reached; the dedupe_key on
-- push_delivery_log guarantees a single send per client per day. (A coarse
-- schedule like every 15 minutes combined with an exact minute match would
-- silently skip most configured reminder times.)
select cron.schedule(
  'daily-checkin-push',
  '* * * * *',
  $$select public.run_daily_push();$$
);

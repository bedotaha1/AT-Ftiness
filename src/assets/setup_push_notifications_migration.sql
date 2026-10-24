-- PWA web-push subscriptions, delivery log, and daily reminder settings.
-- Run in the Supabase SQL editor. Idempotent.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  lang text not null default 'en' check (lang in ('en', 'ar')),
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint push_subscriptions_endpoint_unique unique (endpoint)
);

create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
create policy "Users manage own push subscriptions"
on public.push_subscriptions for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

revoke all on table public.push_subscriptions from anon;
revoke all on table public.push_subscriptions from authenticated;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;

-- Attach the current browser endpoint to the authenticated user. If another
-- account was previously linked to this device, the row is transferred.
create or replace function public.claim_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null,
  p_lang text default 'en'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_lang text := case when p_lang = 'ar' then 'ar' else 'en' end;
begin
  if v_user is null then
    raise exception 'Not authenticated';
  end if;

  if p_endpoint is null
     or length(p_endpoint) > 4096
     or p_p256dh is null
     or p_auth is null then
    raise exception 'Invalid push subscription';
  end if;

  delete from public.push_subscriptions
   where endpoint = p_endpoint
     and user_id <> v_user;

  insert into public.push_subscriptions (
    user_id, endpoint, p256dh, auth, user_agent, lang, updated_at
  )
  values (
    v_user, p_endpoint, p_p256dh, p_auth, p_user_agent, v_lang, now()
  )
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        lang = excluded.lang,
        updated_at = now();
end;
$$;

revoke all on function public.claim_push_subscription(text, text, text, text, text) from public;
grant execute on function public.claim_push_subscription(text, text, text, text, text) to authenticated;

create or replace function public.get_push_subscriber_count()
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;

  return (
    select count(distinct user_id)::int
    from public.push_subscriptions
  );
end;
$$;

revoke all on function public.get_push_subscriber_count() from public;
grant execute on function public.get_push_subscriber_count() to authenticated;

create table if not exists public.push_delivery_log (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('manual', 'daily_checkin')),
  target_date date,
  title text,
  body text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  error text,
  sent_by uuid references public.users(id) on delete set null,
  dedupe_key text unique,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

create index if not exists idx_push_delivery_log_created
  on public.push_delivery_log (created_at desc);

alter table public.push_delivery_log enable row level security;

drop policy if exists "Admins can view push delivery logs" on public.push_delivery_log;
create policy "Admins can view push delivery logs"
on public.push_delivery_log for select
to authenticated
using (public.is_admin());

revoke all on table public.push_delivery_log from anon;
revoke all on table public.push_delivery_log from authenticated;
grant select on table public.push_delivery_log to authenticated;

insert into public.system (id, data)
values (
  'push_settings',
  jsonb_build_object(
    'push', jsonb_build_object(
      'dailyEnabled', true,
      'reminderTime', '20:00',
      'timezone', 'Africa/Cairo',
      'titleEn', 'Daily check-in reminder',
      'bodyEn', 'How did yesterday go? Take a minute to check in.',
      'titleAr', 'تذكير بالتسجيل اليومي',
      'bodyAr', 'كيف كان يوم أمس؟ خذ دقيقة لتسجيل حالتك.'
    )
  )
)
on conflict (id) do nothing;

comment on table public.push_subscriptions is
  'Per-device web-push subscriptions owned by the authenticated client.';
comment on table public.push_delivery_log is
  'Audit/dedupe log for manual and scheduled push notifications.';

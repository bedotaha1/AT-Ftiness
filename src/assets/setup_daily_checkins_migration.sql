-- Daily check-ins: one row per client per local calendar date.
-- Run in the Supabase SQL editor. Idempotent.

create table if not exists public.daily_checkins (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.users(id) on delete cascade,
  checkin_date date not null,
  day_rating text not null,
  nutrition_adherence text not null,
  training_adherence text not null,
  recovery text not null,
  obstacle text not null,
  notes text,
  submitted_at timestamp with time zone not null default now(),
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint daily_checkins_client_date_unique unique (client_id, checkin_date),
  constraint daily_checkins_day_rating_check check (day_rating in ('great', 'okay', 'difficult')),
  constraint daily_checkins_nutrition_check check (nutrition_adherence in ('fully_on_plan', 'mostly_on_plan', 'off_plan')),
  constraint daily_checkins_training_check check (training_adherence in ('followed_plan', 'partially_followed_plan', 'did_not_follow_plan')),
  constraint daily_checkins_recovery_check check (recovery in ('good', 'average', 'poor')),
  constraint daily_checkins_obstacle_check check (obstacle in ('no_major_obstacle', 'hunger_nutrition', 'time_training_other')),
  constraint daily_checkins_notes_length_check check (notes is null or char_length(notes) <= 500)
);

create index if not exists idx_daily_checkins_date
  on public.daily_checkins (checkin_date desc);

-- Keep bookkeeping timestamps server-owned and reject dates outside the
-- local-yesterday window (allowing a small UTC offset tolerance).
create or replace function public.set_daily_checkin_meta()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.notes := nullif(btrim(new.notes), '');
  new.submitted_at := now();
  new.updated_at := now();

  if new.checkin_date is null then
    raise exception 'checkin_date is required';
  end if;

  if new.checkin_date > current_date or new.checkin_date < current_date - 2 then
    raise exception 'Daily check-in date must be yesterday';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_set_daily_checkin_meta on public.daily_checkins;
create trigger trg_set_daily_checkin_meta
  before insert or update on public.daily_checkins
  for each row execute function public.set_daily_checkin_meta();

alter table public.daily_checkins enable row level security;

drop policy if exists "Clients can view own daily check-ins" on public.daily_checkins;
drop policy if exists "Clients can insert own daily check-ins" on public.daily_checkins;
drop policy if exists "Clients can update own daily check-ins" on public.daily_checkins;

-- Clients can read their own rows; admins (coaches) can read all rows.
create policy "Clients can view own daily check-ins"
on public.daily_checkins for select
to authenticated
using (auth.uid() = client_id or public.is_admin());

-- Identity always comes from the authenticated session on insert.
create policy "Clients can insert own daily check-ins"
on public.daily_checkins for insert
to authenticated
with check (auth.uid() = client_id);

-- The same restriction applies to edits/upserts.
create policy "Clients can update own daily check-ins"
on public.daily_checkins for update
to authenticated
using (auth.uid() = client_id)
with check (auth.uid() = client_id);

revoke all on table public.daily_checkins from anon;
revoke all on table public.daily_checkins from authenticated;
grant select, insert, update on table public.daily_checkins to authenticated;

comment on table public.daily_checkins is
  'One client-authored daily check-in per local calendar date, including optional notes.';

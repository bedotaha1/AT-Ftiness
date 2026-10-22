-- Harden coach authorization used by the daily check-in policies.
-- Run in the Supabase SQL editor. Idempotent.

-- Keep the existing admin lookup, but pin the search path for SECURITY DEFINER.
create or replace function public.is_admin()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  admin_status boolean;
begin
  select (role = 'admin') into admin_status
  from public.users
  where id = auth.uid();
  return coalesce(admin_status, false);
end;
$$;

-- New signups are always clients. Admin/coach accounts must be created
-- deliberately from the SQL editor / service role, never through metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, name, email, role, whatsapp)
  values (
    new.id,
    new.raw_user_meta_data->>'name',
    new.email,
    'client',
    new.raw_user_meta_data->>'whatsapp'
  );

  insert into public.plans (id) values (new.id);
  insert into public.checkins (id) values (new.id);
  insert into public.messages (client_id) values (new.id);

  return new;
end;
$$;

-- A client may keep updating their own normal profile fields, but not fields
-- that grant access or change entitlements.
create or replace function public.protect_user_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if public.is_admin() then
    return new;
  end if;

  if new.role is distinct from old.role
     or new.membership_tier is distinct from old.membership_tier
     or new.subscription_start is distinct from old.subscription_start
     or new.subscription_end is distinct from old.subscription_end
     or new.email is distinct from old.email
  then
    raise exception 'Protected profile fields cannot be changed';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_user_privileged_fields on public.users;
create trigger trg_protect_user_privileged_fields
  before update on public.users
  for each row execute function public.protect_user_privileged_fields();

-- Keep the row identity fixed for client self-updates.
drop policy if exists "Users can update their own profile." on public.users;
create policy "Users can update their own profile."
on public.users for update
to authenticated
using (auth.uid() = id or public.is_admin())
with check (auth.uid() = id or public.is_admin());

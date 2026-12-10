-- Apply to a new IronLog Supabase project or upgrade the existing backup table.
-- Existing logs are preserved. The browser still works while this migration is pending.
begin;

create table if not exists public.user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;
revoke all on public.user_data from anon;
grant select, insert, update on public.user_data to authenticated;

drop policy if exists "Users can view their own data" on public.user_data;
drop policy if exists "Users can insert their own data" on public.user_data;
drop policy if exists "Users can update their own data" on public.user_data;

create policy "Users can view their own data"
  on public.user_data for select to authenticated using ((select auth.uid()) = user_id);

create policy "Users can insert their own data"
  on public.user_data for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Users can update their own data"
  on public.user_data for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Issue a fresh revision for each successful update. Browsers match the previous
-- revision to detect edits from another device.
create or replace function public.set_ironlog_backup_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(new.state) is distinct from 'object' then
    raise exception 'IronLog backup state must be a JSON object' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  else
    new.updated_at := clock_timestamp();
  end if;
  return new;
end
$$;

drop trigger if exists set_ironlog_backup_revision on public.user_data;
create trigger set_ironlog_backup_revision
before insert or update on public.user_data
for each row execute function public.set_ironlog_backup_revision();

commit;

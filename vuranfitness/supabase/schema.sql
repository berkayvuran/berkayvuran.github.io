-- Vuran Fitness: database schema (generic; no program content lives here).
--
-- Run top to bottom in the Supabase SQL Editor. The file is idempotent in the sense that every run ends in the
-- same schema, BUT it starts by dropping the app tables: running it again WIPES ALL DATA (programs, workouts,
-- sets, overrides, body weights, settings). That is intended for the first install (the owner chose no backup
-- of the old tables). Run the private seed SQL afterwards.
--
-- Note for seed scripts: in the SQL Editor auth.uid() is NULL, so the `user_id default auth.uid()` columns
-- below do not fill themselves there. A seed must set user_id explicitly (look it up in auth.users).

-- ── 1. Drop the legacy tables and the current ones (children first) ─────────────────────────────────────────
drop table if exists public.workout_logs, public.body_weights, public.programs cascade;
drop table if exists public.set_logs, public.weight_overrides, public.workouts, public.settings cascade;

-- ── 2. Tables ─────────────────────────────────────────────────────────────────────────────────────────────────
-- One row per program cycle. config = ProgramConfig JSON (SPEC 3.2).
create table public.programs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null default 'Program',
  cycle_no    int  not null default 1,
  status      text not null default 'active' check (status in ('active', 'completed', 'archived')),
  config      jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One row per (program, week, workout). Natural key: two devices starting the same workout write one row.
create table public.workouts (
  program_id    uuid not null references public.programs(id) on delete cascade,
  week_no       int  not null check (week_no between 1 and 99),
  workout_code  text not null check (workout_code in ('A', 'B', 'C', 'R1', 'R2')),
  user_id       uuid not null default auth.uid(),
  started_at    timestamptz,
  finished_at   timestamptz,
  skipped       boolean not null default false,
  notes         text,
  primary key (program_id, week_no, workout_code)
);

-- One row per logged work set. Needs its workout row first (composite FK).
create table public.set_logs (
  program_id    uuid not null,
  week_no       int  not null,
  workout_code  text not null,
  slot_code     text not null,
  set_no        int  not null check (set_no between 1 and 8),
  user_id       uuid not null default auth.uid(),
  weight_kg     numeric(6,2),                       -- null = bodyweight
  reps          int  not null check (reps >= 0),
  note          text,
  logged_at     timestamptz not null default now(),
  primary key (program_id, week_no, workout_code, slot_code, set_no),
  foreign key (program_id, week_no, workout_code)
    references public.workouts(program_id, week_no, workout_code) on delete cascade
);

-- "Use this weight in week N for this slot."
create table public.weight_overrides (
  program_id  uuid not null references public.programs(id) on delete cascade,
  week_no     int  not null,
  slot_code   text not null,
  user_id     uuid not null default auth.uid(),
  weight_kg   numeric(6,2) not null,
  primary key (program_id, week_no, slot_code)
);

-- Body weight per program week (the Excel's B1 per week sheet).
create table public.body_weights (
  program_id   uuid not null references public.programs(id) on delete cascade,
  week_no      int  not null,
  user_id      uuid not null default auth.uid(),
  weight_kg    numeric(5,2) not null,
  measured_on  date not null default current_date,
  primary key (program_id, week_no)
);

-- One JSON settings document per user.
create table public.settings (
  user_id     uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- Keepalive target: one row the publishable key may read (daily GitHub Action keeps the project awake).
create table if not exists public.heartbeat (
  id          int primary key,
  touched_at  timestamptz not null default now()
);
insert into public.heartbeat (id) values (1) on conflict (id) do nothing;

-- ── 3. Indexes ────────────────────────────────────────────────────────────────────────────────────────────────
create index if not exists programs_user_status_idx on public.programs (user_id, status);
create index if not exists set_logs_program_slot_week_idx on public.set_logs (program_id, slot_code, week_no);
create index if not exists workouts_program_week_idx on public.workouts (program_id, week_no);
-- At most one active program per user (startNewCycle completes the old one before inserting the new one).
create unique index if not exists programs_one_active_per_user on public.programs (user_id) where status = 'active';

-- ── 4. updated_at trigger ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists programs_set_updated_at on public.programs;
create trigger programs_set_updated_at before update on public.programs
  for each row execute function public.set_updated_at();

drop trigger if exists settings_set_updated_at on public.settings;
create trigger settings_set_updated_at before update on public.settings
  for each row execute function public.set_updated_at();

-- ── 5. Row level security ─────────────────────────────────────────────────────────────────────────────────────
-- Owner-only access for the signed-in user. No policy for anon on these six tables: the publishable key alone
-- reads and writes nothing.
alter table public.programs         enable row level security;
alter table public.workouts         enable row level security;
alter table public.set_logs         enable row level security;
alter table public.weight_overrides enable row level security;
alter table public.body_weights     enable row level security;
alter table public.settings         enable row level security;
alter table public.heartbeat        enable row level security;

do $$
declare
  t text;
  op text;
begin
  foreach t in array array['programs', 'workouts', 'set_logs', 'weight_overrides', 'body_weights', 'settings'] loop
    foreach op in array array['select', 'insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_owner_' || op, t);
      if op = 'select' or op = 'delete' then
        execute format(
          'create policy %I on public.%I for %s to authenticated using (user_id = (select auth.uid()))',
          t || '_owner_' || op, t, op);
      elsif op = 'insert' then
        execute format(
          'create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))',
          t || '_owner_' || op, t);
      else
        execute format(
          'create policy %I on public.%I for update to authenticated '
          'using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
          t || '_owner_' || op, t);
      end if;
    end loop;
  end loop;
end;
$$;

-- heartbeat: read-only for everyone, no write policies.
drop policy if exists heartbeat_read on public.heartbeat;
create policy heartbeat_read on public.heartbeat for select to anon, authenticated using (true);

-- ── 6. Grants ─────────────────────────────────────────────────────────────────────────────────────────────────
-- Start from nothing on the app's tables, then grant exactly what the app needs.
revoke all on table public.programs, public.workouts, public.set_logs, public.weight_overrides,
  public.body_weights, public.settings, public.heartbeat from anon, authenticated;

grant select, insert, update, delete on table public.programs, public.workouts, public.set_logs,
  public.weight_overrides, public.body_weights, public.settings to authenticated;

grant select on table public.heartbeat to anon, authenticated;

-- SignScribe accounts. Run this in the Supabase SQL editor of your project (safe to run again).
-- Also turn on: Authentication > Sign In / Providers > Allow anonymous sign-ins (accounts have no e-mail or password).
-- Each person can read and change only their own rows (row level security).
-- No face data lives here: face vectors stay on the computer (docs/FACE.md).

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- the person's own words per place (the same JSON the app keeps for "My words")
create table if not exists public.user_words (
  user_id uuid primary key references auth.users (id) on delete cascade,
  words jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- where the person stopped last time
create table if not exists public.user_progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  screen integer not null default 1 check (screen between 1 and 14),
  place text not null default 'Clinic' check (place in ('Clinic', 'Shop', 'Work', 'Home')),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_words enable row level security;
alter table public.user_progress enable row level security;

-- new Supabase projects may not give the app access to new tables by themselves; the policies below still limit the rows
grant select, insert, update on
  public.profiles, public.user_settings, public.user_words, public.user_progress
to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'user_settings', 'user_words', 'user_progress'] loop
    execute format('drop policy if exists "own rows select" on public.%I', t);
    execute format('drop policy if exists "own rows insert" on public.%I', t);
    execute format('drop policy if exists "own rows update" on public.%I', t);
    execute format('create policy "own rows select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

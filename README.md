# Bolao da Copa GDG BH

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env.local` from `.env.example` and fill the keys you want to use.
3. Run the app:

   ```bash
   npm run dev
   ```

## Supabase

This project keeps `localStorage` as a fallback, but it can sync profiles, predictions and semifinal picks to Supabase.

### 1. Create the project

1. Go to https://supabase.com and create a new project.
2. Copy the Project URL and anon public key from Project Settings > API.
3. Add them to `.env.local`:

   ```env
   VITE_SUPABASE_URL="https://your-project.supabase.co"
   VITE_SUPABASE_ANON_KEY="your-anon-key"
   ```

### 2. Create the tables

Run this SQL in Supabase SQL Editor:

```sql
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.predictions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  match_id text not null,
  home_score integer,
  away_score integer,
  stake integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, match_id)
);

create table if not exists public.semifinal_picks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  team_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, team_id)
);

alter table public.profiles enable row level security;
alter table public.predictions enable row level security;
alter table public.semifinal_picks enable row level security;

create policy "Public read profiles"
on public.profiles for select
using (true);

create policy "Public insert profiles"
on public.profiles for insert
with check (true);

create policy "Public update profiles"
on public.profiles for update
using (true)
with check (true);

create policy "Public read predictions"
on public.predictions for select
using (true);

create policy "Public insert predictions"
on public.predictions for insert
with check (true);

create policy "Public update predictions"
on public.predictions for update
using (true)
with check (true);

create policy "Public read semifinal picks"
on public.semifinal_picks for select
using (true);

create policy "Public insert semifinal picks"
on public.semifinal_picks for insert
with check (true);

create policy "Public delete semifinal picks"
on public.semifinal_picks for delete
using (true);
```

For a community MVP, these public policies are simple and make the current form-based entry work. For a real competition with prizes, replace this with Supabase Auth and policies like `auth.uid() = user_id`.

If you created the old development schema where `profiles.id` and `user_id` were `text`, the app will still send UUID strings correctly. If you want the database to enforce the UUID type in a fresh/dev database, drop the three tables and run the SQL above again:

```sql
drop table if exists public.semifinal_picks;
drop table if exists public.predictions;
drop table if exists public.profiles;
```

Only do this in development or after exporting data you care about.

Keep the unique e-mail constraint if one participant should only register once. The app creates a fresh UUID for every new profile and lets the database reject duplicated e-mails.

### 3. Enable Realtime

In Supabase, go to Database > Replication and enable Realtime for:

- `profiles`
- `predictions`
- `semifinal_picks`

The app subscribes to these tables and refreshes the ranking when someone changes a prediction.

## How the integration works

- `src/lib/supabase.ts` creates the Supabase client from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- `src/lib/bolaoRepository.ts` is the database layer. It loads all profiles, predictions and semifinal picks, then converts SQL rows into the app types. It also creates new profiles with random UUID ids.
- `src/App.tsx` keeps optimistic local state. When Supabase is configured, it saves remote data too and refreshes when Realtime events arrive. Predictions and semifinal picks are keyed by the profile UUID.
- If Supabase is not configured, the app still works with `localStorage`.

The UUID profile id prevents e-mail from being used as the primary key/FK, which is better for data modeling and avoids leaking e-mails through relationship identifiers. It is not authentication by itself. Use Supabase Auth before running a competition where identity integrity matters.

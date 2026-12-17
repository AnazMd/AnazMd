-- BakkrTomatoes database. Paste into Supabase → SQL Editor → Run.
-- Everyone can read Bakkr's ratings; only Bakkr's account can change them.
-- If you use a different login email for Bakkr, change it in the function below
-- (and set BAKKR_EMAIL in Vercel to match).

create table if not exists public.ratings (
  movie_id   text primary key,
  verdict    text not null check (verdict in ('approved', 'trash', 'skip')),
  title      text not null,
  year       text,
  poster     text,
  thumb      text,
  overview   text,
  rating     text,
  genres     text,
  updated_at timestamptz not null default now()
);

create or replace function public.is_bakkr() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'bakkrthepro@bakkrtomatoes.app'
$$;

alter table public.ratings enable row level security;

drop policy if exists "Anyone can read verdicts" on public.ratings;
create policy "Anyone can read verdicts" on public.ratings
  for select using (verdict <> 'skip' or public.is_bakkr());

drop policy if exists "Only Bakkr adds" on public.ratings;
create policy "Only Bakkr adds" on public.ratings
  for insert to authenticated with check (public.is_bakkr());

drop policy if exists "Only Bakkr edits" on public.ratings;
create policy "Only Bakkr edits" on public.ratings
  for update to authenticated using (public.is_bakkr()) with check (public.is_bakkr());

drop policy if exists "Only Bakkr removes" on public.ratings;
create policy "Only Bakkr removes" on public.ratings
  for delete to authenticated using (public.is_bakkr());

grant select on public.ratings to anon, authenticated;
grant insert, update, delete on public.ratings to authenticated;

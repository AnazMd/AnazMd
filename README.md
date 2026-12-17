# BakkrTomatoes

One critic. One thumb. Every movie.

- **Everyone** sees Bakkr's verdicts: Certified Bakkr Approved vs Certified Trash.
- **Bakkr** logs in (`Bakkrthepro`) and swipes: left = trash, right = approved, up = haven't seen it.

Stack: plain HTML/CSS/JS on **Vercel** (free), **Supabase** (free) for login + database,
**TMDB** for movies via a small server function so the key stays secret.
Without a TMDB key it falls back to Apple's free iTunes movie catalogue.

## Setup

### 1. Supabase (database + login)
1. Create a free project at https://supabase.com.
2. **SQL Editor** → paste all of [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
3. **Authentication → Users → Add user → Create new user**
   - Email: `bakkrthepro@bakkrtomatoes.app` (Bakkr never types this; he logs in as `Bakkrthepro`)
   - Password: Bakkr's password
   - Tick **Auto Confirm User**.
4. **Authentication → Sign In / Providers → Email**: turn off **Allow new users to sign up**.
5. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key**.

### 2. TMDB (movies, optional but recommended)
Sign up at https://www.themoviedb.org → Settings → API → copy the API key (or read access token).

### 3. Vercel (hosting)
1. https://vercel.com → **Add New → Project** → import this GitHub repo. Name it `bakkrtomatoes`.
2. Framework preset: **Other**. No build command.
3. **Environment Variables**:
   | Name | Value |
   |---|---|
   | `TMDB_API_KEY` | TMDB key or token |

   The Supabase URL and publishable key are already built into `api/config.js`
   (set `SUPABASE_URL` / `SUPABASE_ANON_KEY` only to point at a different project).
4. **Deploy** → the site is at `https://bakkrtomatoes.vercel.app`.

If the code isn't on the repo's default branch, either merge it into `main`, or set
Vercel → Project → Settings → Git → **Production Branch** to the branch that has it.

Optional env vars: `BAKKR_USERNAME` (default `Bakkrthepro`), `BAKKR_EMAIL`
(default `bakkrthepro@bakkrtomatoes.app`; if changed, change it in `schema.sql` too).

## Files
- `index.html`, `styles.css`, `app.js` — the site
- `api/config.js` — hands the browser the public Supabase settings
- `api/tmdb.js` — TMDB proxy (keeps the key server-side)
- `supabase/schema.sql` — table + security rules (anyone reads, only Bakkr writes)

This product uses the TMDB API but is not endorsed or certified by TMDB.

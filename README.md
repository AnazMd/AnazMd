# BakkrTomatoes

One critic. One thumb. Every movie.

A mobile-first site where Bakkr logs in with a PIN and swipes through movies:
**left = Certified Trash**, **right = Certified Bakkr Approved**, **up = haven't seen it**.

- Movie data and posters: [TMDB](https://www.themoviedb.org/) (paste a free API key in the *More* tab, or set `tmdbKey` in `config.js`).
  Without a key it falls back to Apple's free iTunes movie catalogue, so it works out of the box.
- Lists: popular, trending, top rated, in cinemas, coming soon, and genres. Search to judge any movie.
- Approved / Trash shelves, undo, copy-the-verdicts-for-the-group-chat, backup and restore.
- Scores are saved in the browser on Bakkr's phone (no server). The PIN is a lock for that device.

Plain HTML/CSS/JS, no build step. Hosted with GitHub Pages.

This product uses the TMDB API but is not endorsed or certified by TMDB.

// Proxy to TMDB so the API key stays on the server (Vercel env var TMDB_API_KEY).
// Accepts a v3 API key or a v4 read access token.
const ALLOWED = [/^\/movie\/(popular|top_rated|now_playing|upcoming)$/, /^\/trending\/movie\/(day|week)$/, /^\/discover\/movie$/, /^\/search\/movie$/, /^\/movie\/\d+$/];

module.exports = async (req, res) => {
  const key = process.env.TMDB_API_KEY;
  if (!key) return res.status(503).json({error: 'TMDB_API_KEY is not set'});
  const {path = '', ...params} = req.query || {};
  if (!ALLOWED.some(r => r.test(path))) return res.status(400).json({error: 'Path not allowed'});

  const u = new URL('https://api.themoviedb.org/3' + path);
  for (const [k, v] of Object.entries(params)) if (typeof v === 'string') u.searchParams.set(k, v);
  u.searchParams.set('language', 'en-US');
  const headers = {accept: 'application/json'};
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; else u.searchParams.set('api_key', key);

  try {
    const r = await fetch(u, {headers});
    const body = await r.text();
    res.setHeader('Content-Type', 'application/json');
    if (r.ok) res.setHeader('Cache-Control', path === '/search/movie' ? 's-maxage=300' : 's-maxage=3600, stale-while-revalidate=86400');
    res.status(r.status === 401 ? 502 : r.status).send(body);
  } catch (e) {
    res.status(502).json({error: 'Could not reach TMDB'});
  }
};

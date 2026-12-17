// Public settings for the browser. The Supabase publishable key is meant to be public;
// Row Level Security in supabase/schema.sql decides who can write.
// Vercel env vars override these defaults.
const DEFAULT_URL = 'https://nyferoumyyaulwmgfqza.supabase.co';
const DEFAULT_KEY = 'sb_publishable_8SSQZixt4kzl0RuSbA8UFw_FkcZhhld';
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || DEFAULT_URL,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || DEFAULT_KEY,
    bakkrUsername: (process.env.BAKKR_USERNAME || 'Bakkrthepro').toLowerCase(),
    bakkrEmail: process.env.BAKKR_EMAIL || 'bakkrthepro@bakkrtomatoes.app',
    tmdb: !!process.env.TMDB_API_KEY
  });
};

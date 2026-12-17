// Public settings for the browser. The Supabase anon key is meant to be public;
// Row Level Security in supabase/schema.sql decides who can write.
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    bakkrUsername: (process.env.BAKKR_USERNAME || 'Bakkrthepro').toLowerCase(),
    bakkrEmail: process.env.BAKKR_EMAIL || 'bakkrthepro@bakkrtomatoes.app',
    tmdb: !!process.env.TMDB_API_KEY
  });
};

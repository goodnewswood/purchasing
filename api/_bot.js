// Server code logs in to the database as "GNWS Automations" since it was
// locked to logged-in people (Ero, Dec 25 2026): GNWS_BOT_EMAIL and
// GNWS_BOT_PASSWORD in Vercel settings. A service role key, if one is ever
// set, needs no login. The underscore keeps Vercel from serving this file.
export async function botLogin(sb) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.GNWS_BOT_PASSWORD) return;
  const { data } = await sb.auth.getSession();
  if (data?.session && data.session.expires_at * 1000 > Date.now() + 300000) return;
  const { error } = await sb.auth.signInWithPassword({
    email: process.env.GNWS_BOT_EMAIL || "gnws-automations@crew.gnws.app",
    password: process.env.GNWS_BOT_PASSWORD,
  });
  if (error) throw new Error(`GNWS Automations couldn't log in to the database: ${error.message}`);
}

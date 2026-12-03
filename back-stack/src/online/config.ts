// Online features (leaderboards, cloud saves). Both values are public by design:
// the publishable key only gives access to what the database rules allow
// (supabase/migrations). While either is empty everything online is off: no UI,
// no requests, and the SDK is never loaded.
export const SUPABASE_URL: string = 'https://ofosyqejfmqgidyoholc.supabase.co';
export const SUPABASE_KEY: string = 'sb_publishable_KE380K4J68_ynaRH3ChiyA__9zaIzHG';

/** This game in the shared arcade database. */
export const GAME_ID = 'back-stack';
/** Accounts log in with a username; the login needs an address, so it gets a made-up one here (no mail is ever sent). */
export const LOGIN_DOMAIN = 'players.pegi4.github.io';

# Online backend (Supabase)

One project serves every game of the arcade (`game` column). The client lives in `src/online/`.

## Setup

1. Create a project and run `migrations/0001_init.sql` in the SQL editor (or `supabase db push`).
2. Authentication settings:
   - **Allow anonymous sign-ins:** on (guests).
   - **Email provider:** on, **Confirm email:** off. Accounts use a made-up address (`<username>@players.pegi4.github.io`, see `LOGIN_DOMAIN`); no mail is ever sent or received. With confirmation on, creating an account fails.
   - **Minimum password length:** 8.
   - Site URL: the game's address. The default rate limits are fine (30 anonymous sign-ins per hour and IP).
3. Put the project URL and the **publishable** key into `src/online/config.ts`, build and deploy. Never put a secret or service_role key there.

## Rules

- RLS is on for every table. Players can read their own save and nothing else directly; they can write nothing directly.
- Writes go through `set_nickname`, `submit_scores`, `put_save` and `delete_my_account` (signed-in players only). `leaderboard` is the only public read and returns no ids.
- Scores only go up and are capped per board (`private.boards`: base + per hour of account age, and a hard maximum). Raise a cap there when an update makes higher scores possible; add rows for a new game or board.
- `private.banned_words` is the nickname filter; it can be edited at any time.
- To remove a cheater's scores, delete their `profiles` row; to keep them out, ban the user in the dashboard.

## Tests

`tests/run.sh` runs the migration and 100 checks (RLS, grants, limits, conflicts) in a throwaway Postgres container.

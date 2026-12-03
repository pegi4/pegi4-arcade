# Online backend (Supabase)

One project serves every game of the arcade (`game` column). The client lives in `src/online/`.

## Setup

1. Create a project and run the files in `migrations/` in order in the SQL editor (or `supabase db push`).
2. Authentication settings:
   - **Allow anonymous sign-ins:** on (guests).
   - **Email provider:** on, **Confirm email:** off. Accounts use a made-up address (`<username>@players.pegi4.github.io`, see `LOGIN_DOMAIN`); no mail is ever sent or received. With confirmation on, creating an account fails.
   - **Minimum password length:** 8.
   - Site URL: the game's address. The default rate limits are fine (30 anonymous sign-ins per hour and IP).
3. Put the project URL and the **publishable** key into `src/online/config.ts`, build and deploy. Never put a secret or service_role key there.

## Rules

- RLS is on for every table. Players can read their own save and nothing else directly; they can write nothing directly.
- Writes go through `set_nickname`, `submit_scores`, `put_save`, `delete_my_account` and `delete_guest` (removes guests only, never an account) (signed-in players only). `leaderboard` is the only public read and returns no ids.
- Scores only go up and are capped per board (`private.boards`: base + per hour of account age, and a hard maximum; guests start with a lower base). What is past the cap is held and sent again later. Raise a cap there when an update makes higher scores possible (the `trophies` maximum is the number of trophies in `src/game/achievements.ts`); add rows for a new game or board.
- `private.banned_words` is the nickname filter; it can be edited at any time (lower case letters only).

## Moderation

Scores come from the players' own devices, so they can be faked within the caps. In the SQL editor:

```sql
-- keep a cheater off every board (they still see their own score)
update public.profiles set hidden = true where nickname = 'Some Name';

-- many at once: guests made in the last day that are near the top right away
update public.profiles p set hidden = true
  from public.scores s join auth.users u on u.id = s.user_id
  where p.id = s.user_id and u.is_anonymous and u.created_at > now() - interval '1 day'
    and s.game = 'back-stack' and s.board = 'best_wave' and s.value > 250;

-- remove them for good, scores and all
delete from auth.users where is_anonymous and id in (select id from public.profiles where hidden);

-- housekeeping: guests that never got a nickname (a failed join)
delete from auth.users u where u.is_anonymous and u.created_at < now() - interval '1 day'
  and not exists (select 1 from public.profiles p where p.id = u.id);
```

To keep a player out, ban the user in the dashboard. Against scripted guests Supabase offers a CAPTCHA (Cloudflare Turnstile) for sign-ups: recommended if the boards get flooded, but the client has to send its token then (`options.captchaToken` in `src/online/online.ts`; not built in). Until then the limit of anonymous sign-ins per hour and IP can be lowered.

## Tests

`tests/run.sh` runs the migration and 148 checks (RLS, grants, limits, conflicts) in a throwaway Postgres container.

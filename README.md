# Hush: demo build

AI Instagram DM front desk for solo lash artists in Pakistan. Owner app (Expo) + client booking page (Next.js) + Supabase (Postgres, anonymous auth, RLS, Edge Functions).

**Live demo:** owner app https://hush-owner.vercel.app · client booking page https://hush-booking.vercel.app/b/<your demo slug> (shown in the owner app's Rules tab). Every visitor gets a private sandbox studio.

```
owner/      Expo Router app: Today, Inbox, Needs your OK (thread), Rules, Simulator
web/        Next.js: /b/<slug> booking page, /pay/<id> advance page (where to send it, then the owner's confirm)
supabase/
  migrations/                tables, RLS, open_slots(), public_studio(), setup_demo()
  tests/db.test.mjs          RLS, slot and booking-rule tests in an in-memory Postgres
  functions/agent            simulator DMs (owner app)
  functions/instagram        real Instagram DMs: login, signed webhook, sending replies
  functions/_shared/handle.ts one client message in, one reply out (both of the above use it)
  functions/checkout         public: slots, hold a slot, advance status, "I've sent it"
  functions/_shared/agent.ts tool-use loop, Claude + free scripted brain, tool routing
  functions/_shared/pay.ts   holds and advances (server only)
```

## Costs: all free

| Piece | Free? | Without it |
|---|---|---|
| Supabase | Free project | Required |
| Payments | None needed | Advances go by JazzCash, Easypaisa or bank; the owner confirms in the app |
| Claude API | Paid (pay as you go) | **Scripted brain**: same tools, same loop, keyword routing, templated replies |

The agent picks Claude automatically when `ANTHROPIC_API_KEY` is set, so adding a key later needs no code change.

## One-time setup (you do these; Claude never handles your keys)

1. supabase.com → New project (free). Then **Authentication → Sign In / Providers → Anonymous sign-ins: on**.
3. In this folder:
   ```
   npx supabase login
   npx supabase link --project-ref <your-ref>
   npx supabase db push
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...       # optional, paid
   npx supabase functions deploy agent
   npx supabase functions deploy checkout --no-verify-jwt
   ```
4. Copy `owner/.env.example` to `owner/.env.local` and `web/.env.example` to `web/.env.local`, and fill in the project URL and the **anon / publishable** key (Project Settings → API). Never the service-role key.

## Instagram DMs

Uses the Instagram API with Instagram Login (no Facebook Page needed). Full steps: [INSTAGRAM_SETUP.md](INSTAGRAM_SETUP.md).

- **Connect:** Rules → Connect Instagram. The token is stored in `ig_links`, which RLS hides from every app; only the server reads it.
- **Incoming:** Meta posts each DM to `functions/v1/instagram`. The body must carry a valid `X-Hub-Signature-256` from the app secret, or it is rejected. Retries are deduplicated by message id.
- **Replies:** Hush answers on Instagram right away. Owner replies, approvals and advance confirmations go out through the same account, but only within Meta's 24-hour window; after that she replies in the Instagram app.
- A photo from a client with a live hold counts as an advance screenshot, so she gets the Confirm card.

## Run

```
cd web && npm run dev          # http://localhost:3000
cd owner && npx expo start --web   # or scan the QR in Expo Go
```

## Test

```
npm ci && npm test     # Node 22.6+
```

- `agent.test.ts`: tool routing (English and Roman Urdu), escalation even when the model skips it, unknown tools rejected, slot picks by day and time, "advance sent" detection.
- `db.test.mjs`: runs every migration in PGlite and checks that an owner never sees, changes or references another studio's rows, anonymous users can't read tables, the public studio view exposes no pay or client data, slots hide confirmed/checking/held bookings and free expired holds, double booking is blocked, and an advance can't exceed the price.

## CI and deploy

`.github/workflows/ci.yml` runs on every push and PR: tests, owner app typecheck + web export, booking site build, and an audit for high/critical vulnerabilities. On `main` it also deploys the Edge Functions once the `SUPABASE_ACCESS_TOKEN` repo secret is set (Supabase → Account → Access Tokens).

Both sites are Vercel projects (`hush-booking` from `web/`, `hush-owner` from `owner/`, see `owner/vercel.json`). Their public Supabase URL and publishable key are set as Vercel env vars. To deploy on every push, connect the repo in each Vercel project (Settings → Git) with the root directory set to `web` or `owner`. Until then: `npx vercel deploy --prod` in each folder.

## Security

- Secrets (Anthropic, service role) live only in Edge Function secrets. The apps hold the public URL and anon key.
- RLS on every table: `owner_id = auth.uid()`. The booking page reads only `public_studio()` and goes through `checkout`.
- RLS write checks also require every referenced service, thread and booking to be the owner's own (`…_same_owner_refs.sql`).
- The public `checkout` function validates every input, and `book`/`sent` are rate-limited per IP (in-memory, per instance).
- Both sites send `nosniff`, `frame-ancestors 'none'`, HSTS and a strict referrer policy.
- Prices and slots come only from tools; `hold_slot` re-checks `open_slots()` and the `no_overlap` constraint blocks double booking.
- A booking is only confirmed by the owner's Confirm in her app. "I've sent it" (DM or advance page) only moves the hold to "checking" and opens an approval; the slot stays blocked meanwhile.

Known, accepted: `npm audit` shows 3 moderate issues in Expo's build tooling (minimatch via @expo/fingerprint); they don't ship to users and npm's only fix is a 6-version Expo downgrade. Before real traffic, turn on CAPTCHA for anonymous sign-ins (Supabase → Auth → Attack Protection) and move the rate limits to a table.

## Not built yet (on purpose)

Automatic JazzCash/Easypaisa checkout (needs a merchant account), screenshot upload, reminders, push, delete-my-data, editing open days, a cron to clean expired holds (queries ignore them already).

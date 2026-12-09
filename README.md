# Hush: demo build

Owner app (Expo) + client booking page (Next.js) + Supabase (Postgres, anonymous auth, RLS, Edge Functions).

```
owner/      Expo Router app: Today, Inbox, Needs your OK (thread), Rules, Simulator
web/        Next.js: /b/<slug> booking page, /pay/<id> advance page (where to send it, then the owner's confirm)
supabase/
  migrations/…_init.sql      tables, RLS, open_slots(), public_studio(), setup_demo()
  functions/agent            the DM agent (simulator calls it; an Instagram webhook would call the same runAgent)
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
   npx supabase secrets set SITE_URL=http://localhost:3000
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...       # optional, paid
   npx supabase functions deploy agent
   npx supabase functions deploy checkout --no-verify-jwt
   ```
4. Copy `owner/.env.example` to `owner/.env.local` and `web/.env.example` to `web/.env.local`, and fill in the project URL and the **anon / publishable** key (Project Settings → API). Never the service-role key.

## Run

```
cd web && npm run dev          # http://localhost:3000
cd owner && npx expo start --web   # or scan the QR in Expo Go
```

## Test

```
node --test supabase/functions/_shared/agent.test.ts
```

## Security

- Secrets (Anthropic, service role) live only in Edge Function secrets. The apps hold the public URL and anon key.
- RLS on every table: `owner_id = auth.uid()`. The booking page reads only `public_studio()` and goes through `checkout`.
- Prices and slots come only from tools; `hold_slot` re-checks `open_slots()` and the `no_overlap` constraint blocks double booking.
- A booking is only confirmed by the owner's Confirm in her app. "I've sent it" (DM or advance page) only moves the hold to "checking" and opens an approval; the slot stays blocked meanwhile.

## Not built yet (on purpose)

Instagram webhook + signature check, automatic JazzCash/Easypaisa checkout (needs a merchant account), screenshot upload, reminders, push, delete-my-data, editing open days, a cron to clean expired holds (queries ignore them already).

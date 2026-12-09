# Connecting Hush to real Instagram DMs

About 20 minutes, once. Meta's screens change often; if a label differs, look for the closest match.

## 1. The Instagram account

The account Hush answers for must be **professional** (Business or Creator). In the Instagram app: Settings → Account type and tools → Switch to professional account. Also turn on Settings → Messages and story replies → Message controls → **Connected tools → Allow access to messages**.

## 2. A Meta app (yours, free)

1. developers.facebook.com → My Apps → **Create app**. Use case: **Manage messaging & content on Instagram**. Name it "Hush".
2. In the app: **Instagram → API setup with Instagram login**.
3. Copy the **Instagram app ID** and **Instagram app secret** shown there. They are not the same as the Meta app ID at the top of the page.

## 3. Tell Meta where Hush lives

Still under API setup with Instagram login:

- **Business login settings → OAuth redirect URIs:**
  `https://vmshjmwviwxzuagvkhdx.supabase.co/functions/v1/instagram`
- **Configure webhooks:**
  - Callback URL: the same address as above
  - Verify token: any long random phrase you make up. You'll paste it again in step 4.
  - After it verifies, subscribe to the **messages** field.

## 4. Give the secrets to Supabase (never to the app or chat)

Supabase → hush → Edge Functions → **Secrets**. Add:

| Name | Value |
|---|---|
| `IG_APP_ID` | Instagram app ID |
| `IG_APP_SECRET` | Instagram app secret |
| `IG_VERIFY_TOKEN` | the phrase from step 3 |

Save the secrets **before** pressing Verify in step 3, so Meta's check gets an answer.

## 5. Testers (no Meta review needed)

While the app is in **Development** mode, it only works for Instagram accounts with a role on it:

- App roles → Roles → **Add people → Instagram Tester** → enter the account (for example @arfahlashbar).
- That account accepts the invite: instagram.com → Settings → Apps and websites → **Tester invites**.

## 6. Connect

Open Hush → Rules → **Connect Instagram**, log in as that account and allow access. The card then reads "Hush answers DMs to @…". Send the account a DM from another Instagram account to test it.

## Before opening it to every artist

Meta's **App Review** for `instagram_business_manage_messages` plus **Business Verification**. It needs a privacy policy URL, a data deletion URL and a screen recording of the flow, and takes days to weeks.

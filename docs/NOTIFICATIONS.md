# Push Notifications — Status, Setup & Mobile Runbook

Last updated: 2026-10-24 (coincides with the client-UX overhaul).

## TL;DR — Does it work today?

| Where | Status | Notes |
|---|---|---|
| Android Chrome / installed PWA | ✅ Works | Standard Web Push (VAPID + `web-push` in the `send-push` Edge Function) |
| iOS Safari (browser) | ✅ Works **only after "Add to Home Screen"** | iOS 16.4+ restriction. The app detects this and shows an install hint (`getPushSupport()` → `ios-install`) |
| **iOS/Android Capacitor app** | ❌ **No notifications** | The WebView has no usable Push Manager. The code returns `native` and renders no reminders card. Requires FCM/APNs (see below) |
| Scheduled daily reminder | ✅ Fixed 2026-10-24 | Previously broken for most times (see "Bugs fixed") |

## How the pipeline works

1. Client enables reminders (`src/pushNotifications.js`) → browser permission →
   `pushManager.subscribe()` with the VAPID public key from `src/pushConfig.js`.
2. The subscription (endpoint + p256dh + auth) is stored via the
   `claim_push_subscription` RPC in `public.push_subscriptions`.
3. `send-push` Edge Function (`supabase/functions/send-push/index.ts`) sends via
   `web-push` to each subscription. It supports:
   - `audience: 'all' | 'missing' | 'client' | 'me'` (manual mode, admin JWT),
   - `mode: 'scheduled'` (cron mode, `x-cron-secret` header).
4. `public/sw.js` shows the notification and focuses/navigates the app on click.
5. Delivery results land in `public.push_delivery_log` (visible in the coach's
   Push Notifications tab).

## Configuration checklist (all must be true)

- [ ] `supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com CRON_SECRET=...`
      for the `send-push` function. The **public** key must be the pair of the
      private key and must match the value committed in `src/pushConfig.js`.
- [ ] `push_cron_config` row inserted (not committed by design):
      `INSERT INTO public.push_cron_config (function_url, cron_secret) VALUES
       ('https://<project-ref>.supabase.co/functions/v1/send-push', '<CRON_SECRET>');`
- [ ] `setup_push_notifications_migration.sql` and
      `setup_push_scheduler_migration.sql` run in the SQL Editor.
- [ ] Client granted notification permission (bell/enable card in Daily tab).

## Bugs fixed (2026-10-24)

1. **Silent scheduling failure.** The cron job ran `*/15 * * * *` but the Edge
   Function only sent when the configured reminder time matched the current
   minute **exactly** — so reminder times like `09:07` never fired (it only
   worked for :00/:15/:30/:45). The job now runs **every minute** and sends
   once `reminderTime <= localTime` for the day; the `dedupe_key` upsert
   guarantees one send per client per day. Re-run
   `src/assets/setup_push_scheduler_migration.sql` to update the schedule.
2. **15-minute increment restriction removed** from the coach's reminder-time
   picker (it existed to mask bug #1).
3. **No end-to-end test.** The Push tab now has a **"Send me a test"** button
   (`audience: 'me'`) that pushes to the coach's own browser through the full
   pipeline and reports delivery.

## Testing

1. Open the coach panel → Push Notifications → **Send me a test**.
   You should get a notification within seconds; the delivery log gains a
   `kind = 'test'` row.
2. If nothing arrives:
   - check the browser's site notification permission (must be *Allowed*),
   - check `push_delivery_log.status/error` for the failure reason,
   - verify the VAPID secrets (`send-push` returns
     `Push notifications are not configured` when they are missing).
3. Scheduled reminders: set the reminder time 2 minutes in the future and wait;
   only clients who have **not** submitted yesterday's check-in are targeted.

## Making notifications work on mobile (native apps)

Web Push cannot reach the Capacitor shells — pick one:

### Option A — full push (recommended long-term)

1. **Firebase project** → add Android + iOS apps → download
   `google-services.json` (Android) and `GoogleService-Info.plist` (iOS).
2. **Apple Developer** → create an APNs auth key (`.p8`) + Key ID + Team ID.
3. `npm i @capacitor/push-notifications` and register the plugin in both native
   projects (`npx cap sync`).
4. New table `device_push_tokens (user_id, token, platform, updated_at)` with
   the same `claim`-style RPC used for web subscriptions.
5. Extend `send-push`: route web endpoints via `web-push`, Android tokens via
   the FCM HTTP v1 API, iOS tokens via APNs (or FCM for both).
6. Call `PushNotifications.requestPermissions()` + `register()` from the client
   when `getPushSupport() === 'native'` (that branch currently refuses).

### Option B — local reminders only (quick win, no server)

`@capacitor/local-notifications` schedules the daily check-in reminder on the
device itself. No FCM/APNs, works offline. Limitation: the coach's real-time
pushes (chat reply, broadcast) will not reach native users.

## iOS notes

- iOS Safari: web push works **only** for the installed home-screen app
  (iOS 16.4+). The `ios-install` support state already shows the right hint.
- The native shell needs APNs — there is no web fallback inside WKWebView.

## Related files

- `src/pushNotifications.js` — subscribe/claim/unsubscribe, platform detection
- `src/pushConfig.js` — public VAPID key
- `public/sw.js` — push display + click handling + offline app shell
- `supabase/functions/send-push/index.ts` — sender (manual + scheduled)
- `src/assets/setup_push_notifications_migration.sql` — tables + RPCs
- `src/assets/setup_push_scheduler_migration.sql` — pg_cron job
- Coach UI: Push tab in `src/AdminDashboard.jsx` (settings, manual send,
  "Send me a test", delivery log)

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') || ''
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') || ''
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || 'mailto:bedotaha11@gmail.com'
const CRON_SECRET = Deno.env.get('CRON_SECRET') || ''

const DEFAULT_TITLE_EN = 'Daily check-in reminder'
const DEFAULT_BODY_EN = 'How did yesterday go? Take a minute to check in.'
const DEFAULT_TITLE_AR = 'تذكير بالتسجيل اليومي'
const DEFAULT_BODY_AR = 'كيف كان يوم أمس؟ خذ دقيقة لتسجيل حالتك.'
const DEFAULT_URL = '/?tab=daily#daily-checkin'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

function getZonedParts(timeZone: string) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'long',
    hourCycle: 'h23',
  }).formatToParts(new Date())

  const parts: Record<string, string> = {}
  for (const part of formatted) {
    if (part.type !== 'literal') parts[part.type] = part.value
  }
  return parts
}

function normalizeTimeZone(value: unknown) {
  const zone = typeof value === 'string' && value.trim() ? value.trim() : 'Africa/Cairo'
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date())
    return zone
  } catch (error) {
    return 'Africa/Cairo'
  }
}

function shiftDate(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00Z`)
  shifted.setUTCDate(shifted.getUTCDate() + days)
  return shifted.toISOString().slice(0, 10)
}

function isValidDate(value: string) {
  if (!DATE_RE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function normalizeUrl(value: unknown) {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length <= 500 && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return trimmed
    }
  }
  return DEFAULT_URL
}

async function getPushSettings() {
  const { data, error } = await admin
    .from('system')
    .select('data')
    .eq('id', 'push_settings')
    .maybeSingle()

  if (error) throw error
  return (data?.data?.push || {}) as Record<string, unknown>
}

async function getAdminUser(req: Request) {
  const authorization = req.headers.get('Authorization') || ''
  if (!authorization.startsWith('Bearer ')) return null

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser()

  if (authError || !user) return null

  const { data: profile, error: profileError } = await userClient
    .from('users')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError || profile?.role !== 'admin') return null
  return user
}

// ─── Delivery engine ───────────────────────────────────────────
type Target = { id: string; name: string | null }
type SendResult = { targeted: number; sent: number; failed: number; removed: number }
type Notification = { title: string; body: string; url: string; tag: string }

async function getSubscriptionsByUser(userIds: string[]) {
  const { data, error } = await admin
    .from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth, lang')
    .in('user_id', userIds)
  if (error) throw error

  const map = new Map<string, { endpoint: string; p256dh: string; auth: string; lang: string | null }[]>()
  for (const subscription of data || []) {
    const current = map.get(subscription.user_id) || []
    current.push(subscription)
    map.set(subscription.user_id, current)
  }
  return map
}

// Claims delivery-log rows (dedupe-aware) then sends to every claimed client.
async function deliver(
  targets: Target[],
  build: (lang: 'en' | 'ar', clientId: string) => Notification,
  opts: {
    kind: string
    targetDate: string | null
    sentBy: string | null
    dedupeKey?: (clientId: string) => string | null
    fixedTitle?: string
    fixedBody?: string
  },
): Promise<SendResult> {
  const empty: SendResult = { targeted: 0, sent: 0, failed: 0, removed: 0 }
  if (!targets.length) return empty

  const subsByUser = await getSubscriptionsByUser(targets.map(t => t.id))
  const eligible = targets.filter(t => (subsByUser.get(t.id) || []).length > 0)
  if (!eligible.length) return empty

  const logRows = eligible.map(client => {
    const preview = opts.fixedTitle != null
      ? { title: opts.fixedTitle, body: opts.fixedBody || '' }
      : build('en', client.id)
    return {
      client_id: client.id,
      kind: opts.kind,
      target_date: opts.targetDate,
      title: preview.title,
      body: preview.body,
      status: 'pending',
      sent_by: opts.sentBy,
      dedupe_key: opts.dedupeKey ? opts.dedupeKey(client.id) : null,
    }
  })

  let insertedLogs: { id: string; client_id: string }[] = []
  if (opts.dedupeKey) {
    const { data, error } = await admin
      .from('push_delivery_log')
      .upsert(logRows, { onConflict: 'dedupe_key', ignoreDuplicates: true })
      .select('id, client_id')
    if (error) throw error
    insertedLogs = (data || []) as { id: string; client_id: string }[]
  } else {
    const { data, error } = await admin
      .from('push_delivery_log')
      .insert(logRows)
      .select('id, client_id')
    if (error) throw error
    insertedLogs = (data || []) as { id: string; client_id: string }[]
  }

  const claimedIds = new Set(insertedLogs.map(row => row.client_id))
  const logsByClient = new Map(insertedLogs.map(row => [row.client_id, row.id]))
  const claimedTargets = eligible.filter(client => claimedIds.has(client.id))
  if (!claimedTargets.length) return empty

  let sentClients = 0
  let failedClients = 0
  const expiredEndpoints: string[] = []

  for (const client of claimedTargets) {
    const clientSubscriptions = subsByUser.get(client.id) || []
    let sentForClient = 0
    let lastError = ''

    for (const subscription of clientSubscriptions) {
      const language = subscription.lang === 'ar' ? 'ar' : 'en'
      const notification = build(language, client.id)
      const payload = JSON.stringify({
        title: notification.title,
        body: notification.body,
        url: notification.url,
        icon: '/favicon.png',
        badge: '/favicon.png',
        tag: notification.tag,
      })

      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          { TTL: 3600 },
        )
        sentForClient++
      } catch (sendError) {
        const statusCode = (sendError as { statusCode?: number }).statusCode
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(subscription.endpoint)
        }
        lastError = String(
          (sendError as { body?: string; message?: string })?.body ||
            (sendError as { message?: string })?.message ||
            'Push failed',
        ).slice(0, 500)
      }
    }

    if (sentForClient > 0) sentClients++
    else failedClients++

    const logId = logsByClient.get(client.id)
    if (logId) {
      const { error: updateError } = await admin
        .from('push_delivery_log')
        .update({
          status: sentForClient > 0 ? 'sent' : 'failed',
          error: sentForClient > 0 ? null : lastError || 'No subscription accepted the message',
          updated_at: new Date().toISOString(),
        })
        .eq('id', logId)
      if (updateError) console.error('Unable to update push delivery log', updateError)
    }
  }

  if (expiredEndpoints.length) {
    const { error: cleanupError } = await admin
      .from('push_subscriptions')
      .delete()
      .in('endpoint', expiredEndpoints)
    if (cleanupError) console.error('Unable to remove expired push subscriptions', cleanupError)
  }

  return { targeted: claimedTargets.length, sent: sentClients, failed: failedClients, removed: expiredEndpoints.length }
}

// ─── Scheduled tasks ───────────────────────────────────────────
// 1. Daily check-in reminder — once the configured Cairo time is reached,
//    only to clients missing yesterday's check-in.
async function runScheduledCheckin(
  settings: Record<string, unknown>,
  localDate: string,
  localTime: string,
  force: boolean,
) {
  if (settings.dailyEnabled === false) return { skipped: 'disabled' }

  const reminderTime = typeof settings.reminderTime === 'string' ? settings.reminderTime : ''
  if (!force && (!/^\d{2}:\d{2}$/.test(reminderTime) || reminderTime > localTime)) {
    return { skipped: 'not_time', localTime }
  }

  const targetDate = shiftDate(localDate, -1)
  const { data: clients, error: clientsError } = await admin
    .from('users')
    .select('id, name')
    .eq('role', 'client')
  if (clientsError) throw clientsError

  const { data: checkins, error: checkinsError } = await admin
    .from('daily_checkins')
    .select('client_id')
    .eq('checkin_date', targetDate)
  if (checkinsError) throw checkinsError

  const submitted = new Set((checkins || []).map(row => row.client_id))
  const targets = (clients || []).filter(client => !submitted.has(client.id))

  const titleEn = (String(settings.titleEn || DEFAULT_TITLE_EN).trim() || DEFAULT_TITLE_EN).slice(0, 120)
  const bodyEn = (String(settings.bodyEn || DEFAULT_BODY_EN).trim() || DEFAULT_BODY_EN).slice(0, 500)
  const titleAr = (String(settings.titleAr || DEFAULT_TITLE_AR).trim() || DEFAULT_TITLE_AR).slice(0, 120)
  const bodyAr = (String(settings.bodyAr || DEFAULT_BODY_AR).trim() || DEFAULT_BODY_AR).slice(0, 500)

  const result = await deliver(
    targets,
    (lang) => lang === 'ar'
      ? { title: titleAr, body: bodyAr, url: DEFAULT_URL, tag: `daily-checkin-${targetDate}` }
      : { title: titleEn, body: bodyEn, url: DEFAULT_URL, tag: `daily-checkin-${targetDate}` },
    {
      kind: 'daily_checkin',
      targetDate,
      sentBy: null,
      dedupeKey: (id) => `daily_checkin:${id}:${targetDate}`,
    },
  )
  return { ...result, targetDate }
}

// 2. Weekly progress report — Saturday morning, once per report window.
async function runWeeklyReports(localDate: string, localTime: string, weekday: string, force: boolean) {
  if (!force && (weekday !== 'Saturday' || localTime < '09:00')) {
    return { skipped: 'not_due', weekday, localTime }
  }

  const weekEnd = shiftDate(localDate, -1)
  const { data: clients, error: clientsError } = await admin
    .from('users')
    .select('id, name')
    .eq('role', 'client')
  if (clientsError) throw clientsError

  const result = await deliver(
    (clients || []) as Target[],
    (lang) => lang === 'ar'
      ? {
          title: 'تقرير أسبوعك جاهز 🎉',
          body: 'راجع تمارينك وتسجيلاتك وتقدمك من الأسبوع الماضي.',
          url: '/?tab=daily#weekly-report',
          tag: `weekly-report-${weekEnd}`,
        }
      : {
          title: 'Your week in review is ready 🎉',
          body: 'Check your training, check-ins and progress from last week.',
          url: '/?tab=daily#weekly-report',
          tag: `weekly-report-${weekEnd}`,
        },
    {
      kind: 'weekly_report',
      targetDate: weekEnd,
      sentBy: null,
      dedupeKey: (id) => `weekly_report:${id}:${weekEnd}`,
    },
  )
  return { ...result, weekEnd }
}

// 3. Auto-nudges — inactivity + expiring subscriptions, plus a morning
//    digest push for the coach when someone needs attention.
async function runNudges(localDate: string, localTime: string, force: boolean) {
  if (!force && localTime < '09:00') return { skipped: 'not_due', localTime }

  const { data: clients, error: clientsError } = await admin
    .from('users')
    .select('id, name, last_workout_date, created_at, subscription_end, snoozed_until')
    .eq('role', 'client')
  if (clientsError) throw clientsError

  const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000)
  const threeDaysAhead = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
  const now = new Date()

  const summary: Record<string, number> = { workout: 0, expiry: 0, digest: 0 }

  const inactiveTargets: Target[] = []
  const expiringTargets: { target: Target; endDate: string }[] = []

  for (const client of clients || []) {
    const snoozed = client.snoozed_until ? new Date(client.snoozed_until) > now : false
    if (snoozed) continue

    const lastWorkout = client.last_workout_date
      ? new Date(client.last_workout_date)
      : client.created_at ? new Date(client.created_at) : null
    if (lastWorkout && lastWorkout < fourDaysAgo) {
      inactiveTargets.push({ id: client.id, name: client.name })
    }

    if (client.subscription_end) {
      const end = new Date(client.subscription_end)
      if (end >= now && end <= threeDaysAhead) {
        expiringTargets.push({
          target: { id: client.id, name: client.name },
          endDate: client.subscription_end.slice(0, 10),
        })
      }
    }
  }

  const workoutResult = await deliver(
    inactiveTargets,
    (lang) => lang === 'ar'
      ? { title: 'اشتقنالك 💪', body: 'لم تسجل تمريناً منذ 4 أيام — حان وقت العودة!', url: '/?tab=training', tag: `nudge-workout-${localDate}` }
      : { title: 'We miss you 💪', body: "You haven't logged a workout in 4 days — time to get back!", url: '/?tab=training', tag: `nudge-workout-${localDate}` },
    {
      kind: 'nudge_workout',
      targetDate: localDate,
      sentBy: null,
      dedupeKey: (id) => `nudge:workout:${id}:${localDate}`,
    },
  )
  summary.workout = workoutResult.sent

  const expiringByDate = new Map<string, Target[]>()
  for (const item of expiringTargets) {
    const list = expiringByDate.get(item.endDate) || []
    list.push(item.target)
    expiringByDate.set(item.endDate, list)
  }
  for (const [endDate, list] of expiringByDate) {
    const expiryResult = await deliver(
      list,
      (lang) => lang === 'ar'
        ? { title: 'اشتراكك ينتهي قريباً ⏳', body: `تنتهي صلاحيتك في ${endDate} — تواصل مع المدرب للتجديد.`, url: '/?tab=daily', tag: `nudge-expiry-${endDate}` }
        : { title: 'Your plan expires soon ⏳', body: `Your access ends on ${endDate} — contact your coach to renew.`, url: '/?tab=daily', tag: `nudge-expiry-${endDate}` },
      {
        kind: 'nudge_expiry',
        targetDate: endDate,
        sentBy: null,
        dedupeKey: (id) => `nudge:expiry:${id}:${endDate}`,
      },
    )
    summary.expiry += expiryResult.sent
  }

  // Coach digest — pushed to coach/admin devices when someone needs attention
  const atRiskCount = inactiveTargets.length + expiringTargets.length
  if (atRiskCount > 0) {
    const { data: admins, error: adminsError } = await admin
      .from('users')
      .select('id, name')
      .eq('role', 'admin')
    if (adminsError) throw adminsError

    const digestResult = await deliver(
      (admins || []) as Target[],
      (lang) => lang === 'ar'
        ? { title: `⚠️ ${atRiskCount} عملاء يحتاجون انتباهك`, body: 'افتح لوحة صحة العملاء لمتابعتهم.', url: '/', tag: `nudge-digest-${localDate}` }
        : { title: `⚠️ ${atRiskCount} clients need attention`, body: 'Open the Client Health panel to follow up.', url: '/', tag: `nudge-digest-${localDate}` },
      {
        kind: 'nudge_digest',
        targetDate: localDate,
        sentBy: null,
        dedupeKey: (id) => `nudge:digest:${id}:${localDate}`,
      },
    )
    summary.digest = digestResult.sent
  }

  return summary
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const isScheduled = body.mode === 'scheduled'

    if (isScheduled) {
      const providedSecret = req.headers.get('x-cron-secret') || ''
      if (!CRON_SECRET || providedSecret !== CRON_SECRET) {
        return json({ error: 'Unauthorized' }, 401)
      }
    } else {
      const adminUser = await getAdminUser(req)
      if (!adminUser) return json({ error: 'Unauthorized' }, 401)
      body._adminUserId = adminUser.id
    }

    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      console.error('VAPID keys are not configured')
      return json({ error: 'Push notifications are not configured' }, 500)
    }

    try {
      webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
    } catch (vapidError) {
      console.error('Unable to configure VAPID details', vapidError)
      return json({ error: 'Push notifications are not configured' }, 500)
    }

    const settings = await getPushSettings()
    const timeZone = normalizeTimeZone(settings.timezone)
    const zoned = getZonedParts(timeZone)
    const localDate = `${zoned.year}-${zoned.month}-${zoned.day}`
    const localTime = `${zoned.hour}:${zoned.minute}`
    const weekday = zoned.weekday || ''

    // ── Scheduled mode: three jobs share the every-minute cron ──
    if (isScheduled) {
      const force = !!body.force
      const tasks: [string, () => Promise<unknown>][] = [
        ['daily', () => runScheduledCheckin(settings, localDate, localTime, force)],
        ['weekly', () => runWeeklyReports(localDate, localTime, weekday, force)],
        ['nudges', () => runNudges(localDate, localTime, force)],
      ]
      const results: Record<string, unknown> = {}
      for (const [name, task] of tasks) {
        try {
          results[name] = await task()
        } catch (error) {
          console.error(`send-push task "${name}" failed`, error)
          results[name] = { error: String((error as Error)?.message || error) }
        }
      }
      return json({ ok: true, mode: 'scheduled', localDate, localTime, weekday, ...results })
    }

    // ── Manual mode (coach panel) ──
    const audience = String(body.audience || '')
    if (!['all', 'missing', 'client', 'me'].includes(audience)) {
      return json({ error: 'Invalid audience' }, 400)
    }

    const title = String(body.title || '').trim()
    const messageBody = String(body.body || '').trim()
    if (!title || title.length > 120) {
      return json({ error: 'Title must be between 1 and 120 characters' }, 400)
    }
    if (!messageBody || messageBody.length > 500) {
      return json({ error: 'Message must be between 1 and 500 characters' }, 400)
    }

    const notificationUrl = normalizeUrl(body.url)
    const clientId = audience === 'client' ? String(body.clientId || '') : ''
    if (audience === 'client' && !UUID_RE.test(clientId)) {
      return json({ error: 'Invalid client id' }, 400)
    }

    const targetDateValue = audience === 'missing'
      ? String(body.targetDate || shiftDate(localDate, -1))
      : shiftDate(localDate, -1)
    if (audience === 'missing' && (!isValidDate(targetDateValue) || targetDateValue > localDate)) {
      return json({ error: 'Invalid target date' }, 400)
    }

    let targets: Target[] = []
    if (audience === 'me') {
      targets = [{ id: body._adminUserId as string, name: 'Coach' }]
    } else {
      const { data: clients, error: clientsError } = await admin
        .from('users')
        .select('id, name')
        .eq('role', 'client')
      if (clientsError) throw clientsError

      targets = (clients || []) as Target[]

      if (audience === 'client') {
        targets = targets.filter(client => client.id === clientId)
        if (!targets.length) return json({ error: 'Client not found' }, 404)
      }

      if (audience === 'missing') {
        const { data: checkins, error: checkinsError } = await admin
          .from('daily_checkins')
          .select('client_id')
          .eq('checkin_date', targetDateValue)
        if (checkinsError) throw checkinsError
        const submitted = new Set((checkins || []).map(row => row.client_id))
        targets = targets.filter(client => !submitted.has(client.id))
      }
    }

    const result = await deliver(
      targets,
      () => ({ title, body: messageBody, url: notificationUrl, tag: `manual-${Date.now()}` }),
      {
        kind: audience === 'me' ? 'test' : 'manual',
        targetDate: audience === 'missing' ? targetDateValue : null,
        sentBy: body._adminUserId as string,
        fixedTitle: title,
        fixedBody: messageBody,
      },
    )

    return json({
      ok: true,
      mode: 'manual',
      targeted: result.targeted,
      sent: result.sent,
      failed: result.failed,
      removedSubscriptions: result.removed,
      targetDate: targetDateValue,
      localTime,
    })
  } catch (error) {
    console.error('send-push failed', error)
    return json({ error: 'Unable to send notifications' }, 500)
  }
})

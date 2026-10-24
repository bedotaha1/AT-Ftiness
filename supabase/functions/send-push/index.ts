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

    if (isScheduled) {
      if (settings.dailyEnabled === false) {
        return json({ ok: true, skipped: 'disabled' })
      }
      const reminderTime = typeof settings.reminderTime === 'string' ? settings.reminderTime : ''
      // The cron runs every minute. Send once the configured time has been
      // reached today; the dedupe_key upsert below guarantees a single send
      // per client per day (an exact-minute match would silently miss most
      // configured times when the cron ran on a coarse schedule).
      if (!body.force && (!/^\d{2}:\d{2}$/.test(reminderTime) || reminderTime > localTime)) {
        return json({ ok: true, skipped: 'not_time', localTime })
      }
    }

    const audience = isScheduled ? 'missing' : String(body.audience || '')
    if (!['all', 'missing', 'client', 'me'].includes(audience)) {
      return json({ error: 'Invalid audience' }, 400)
    }

    const targetDateValue = isScheduled
      ? shiftDate(localDate, -1)
      : String(body.targetDate || shiftDate(localDate, -1))
    if (!isValidDate(targetDateValue) || targetDateValue > localDate) {
      return json({ error: 'Invalid target date' }, 400)
    }
    const targetDate = targetDateValue

    const title = isScheduled ? '' : String(body.title || '').trim()
    const messageBody = isScheduled ? '' : String(body.body || '').trim()
    if (!isScheduled && (!title || title.length > 120)) {
      return json({ error: 'Title must be between 1 and 120 characters' }, 400)
    }
    if (!isScheduled && (!messageBody || messageBody.length > 500)) {
      return json({ error: 'Message must be between 1 and 500 characters' }, 400)
    }

    const notificationUrl = normalizeUrl(body.url)
    const clientId = audience === 'client' ? String(body.clientId || '') : ''
    if (audience === 'client' && !UUID_RE.test(clientId)) {
      return json({ error: 'Invalid client id' }, 400)
    }

    let targets: { id: string; name: string | null }[] = []

    if (audience === 'me') {
      // "Send me a test notification" — target the requesting admin's own
      // subscriptions so the whole pipeline can be verified in one click.
      targets = [{ id: body._adminUserId as string, name: 'Coach' }]
    } else {
      const { data: clients, error: clientsError } = await admin
        .from('users')
        .select('id, name')
        .eq('role', 'client')
      if (clientsError) throw clientsError

      targets = (clients || []) as { id: string; name: string | null }[]

      if (audience === 'client') {
        targets = targets.filter(client => client.id === clientId)
        if (!targets.length) return json({ error: 'Client not found' }, 404)
      }
    }

    if (audience === 'missing') {
      const { data: checkins, error: checkinsError } = await admin
        .from('daily_checkins')
        .select('client_id')
        .eq('checkin_date', targetDate)
      if (checkinsError) throw checkinsError
      const submitted = new Set((checkins || []).map(row => row.client_id))
      targets = targets.filter(client => !submitted.has(client.id))
    }

    if (!targets.length) {
      return json({ ok: true, mode: isScheduled ? 'scheduled' : 'manual', targeted: 0, sent: 0, failed: 0 })
    }

    const targetIds = targets.map(client => client.id)
    const { data: subscriptions, error: subscriptionsError } = await admin
      .from('push_subscriptions')
      .select('user_id, endpoint, p256dh, auth, lang')
      .in('user_id', targetIds)
    if (subscriptionsError) throw subscriptionsError

    const subscriptionsByUser = new Map<string, any[]>()
    for (const subscription of subscriptions || []) {
      const current = subscriptionsByUser.get(subscription.user_id) || []
      current.push(subscription)
      subscriptionsByUser.set(subscription.user_id, current)
    }

    const eligibleTargets = targets.filter(
      client => (subscriptionsByUser.get(client.id) || []).length > 0
    )

    if (!eligibleTargets.length) {
      return json({
        ok: true,
        mode: isScheduled ? 'scheduled' : 'manual',
        targeted: 0,
        sent: 0,
        failed: 0,
        message: 'No subscribed clients matched.',
      })
    }

    const titleEn = (String(settings.titleEn || DEFAULT_TITLE_EN).trim() || DEFAULT_TITLE_EN).slice(0, 120)
    const bodyEn = (String(settings.bodyEn || DEFAULT_BODY_EN).trim() || DEFAULT_BODY_EN).slice(0, 500)
    const titleAr = (String(settings.titleAr || DEFAULT_TITLE_AR).trim() || DEFAULT_TITLE_AR).slice(0, 120)
    const bodyAr = (String(settings.bodyAr || DEFAULT_BODY_AR).trim() || DEFAULT_BODY_AR).slice(0, 500)

    const logRows = eligibleTargets.map(client => ({
      client_id: client.id,
      kind: isScheduled ? 'daily_checkin' : audience === 'me' ? 'test' : 'manual',
      target_date: audience === 'missing' || isScheduled ? targetDate : null,
      title: isScheduled ? titleEn : title,
      body: isScheduled ? bodyEn : messageBody,
      status: 'pending',
      sent_by: isScheduled ? null : body._adminUserId,
      dedupe_key: isScheduled ? `daily_checkin:${client.id}:${targetDate}` : null,
    }))

    let insertedLogs: { id: string; client_id: string }[] = []

    if (isScheduled) {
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
    const claimedTargets = eligibleTargets.filter(client => claimedIds.has(client.id))

    if (!claimedTargets.length) {
      return json({
        ok: true,
        mode: isScheduled ? 'scheduled' : 'manual',
        targeted: 0,
        sent: 0,
        failed: 0,
        skipped: isScheduled ? 'already_sent' : 'none',
      })
    }

    let sentClients = 0
    let failedClients = 0
    const expiredEndpoints: string[] = []

    for (const client of claimedTargets) {
      const clientSubscriptions = subscriptionsByUser.get(client.id) || []
      let sentForClient = 0
      let lastError = ''

      for (const subscription of clientSubscriptions) {
        const language = subscription.lang === 'ar' ? 'ar' : 'en'
        const notificationTitle = isScheduled
          ? language === 'ar'
            ? titleAr
            : titleEn
          : title
        const notificationBody = isScheduled
          ? language === 'ar'
            ? bodyAr
            : bodyEn
          : messageBody

        const payload = JSON.stringify({
          title: notificationTitle,
          body: notificationBody,
          url: notificationUrl,
          icon: '/favicon.png',
          badge: '/favicon.png',
          tag: isScheduled
            ? `daily-checkin-${targetDate}`
            : `manual-${Date.now()}-${client.id}`,
        })

        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            payload,
            { TTL: 3600 }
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
              'Push failed'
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

    return json({
      ok: true,
      mode: isScheduled ? 'scheduled' : 'manual',
      targeted: claimedTargets.length,
      sent: sentClients,
      failed: failedClients,
      removedSubscriptions: expiredEndpoints.length,
      targetDate,
      localTime,
    })
  } catch (error) {
    console.error('send-push failed', error)
    return json({ error: 'Unable to send notifications' }, 500)
  }
})

import { supabase } from './supabaseClient'
import { VAPID_PUBLIC_KEY } from './pushConfig'

const SERVICE_WORKER_PATH = '/sw.js'

function isNativeApp() {
  if (typeof window === 'undefined') return false
  const capacitor = window.Capacitor
  if (typeof capacitor?.isNativePlatform === 'function') {
    return capacitor.isNativePlatform()
  }
  return (
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:'
  )
}

function isIOSDevice() {
  if (typeof navigator === 'undefined') return false
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

function isStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

export function getPushSupport() {
  if (isNativeApp()) return 'native'
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'unsupported'
  }
  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return 'unsupported'
  }
  if (isIOSDevice() && !isStandalone()) return 'ios-install'
  return 'supported'
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let index = 0; index < rawData.length; index++) {
    outputArray[index] = rawData.charCodeAt(index)
  }
  return outputArray
}

async function ensureRegistration() {
  await navigator.serviceWorker.register(SERVICE_WORKER_PATH)
  return navigator.serviceWorker.ready
}

async function getExistingSubscription() {
  if (getPushSupport() !== 'supported') return null
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return null
    return registration.pushManager.getSubscription()
  } catch (error) {
    console.warn('Unable to read push subscription', error)
    return null
  }
}

async function linkSubscription(userId, lang) {
  if (!userId) return { linked: false }
  if (getPushSupport() !== 'supported') return { linked: false }
  if (Notification.permission !== 'granted') return { linked: false }

  const subscription = await getExistingSubscription()
  if (!subscription) return { linked: false }

  const payload = subscription.toJSON()
  const keys = payload.keys || {}
  if (!payload.endpoint || !keys.p256dh || !keys.auth) {
    return { linked: false }
  }

  const { error } = await supabase.rpc('claim_push_subscription', {
    p_endpoint: payload.endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
    p_user_agent: navigator.userAgent,
    p_lang: lang === 'ar' ? 'ar' : 'en',
  })

  if (error) throw error
  return { linked: true, subscription }
}

export async function claimExistingPushSubscription(userId, lang = 'en') {
  if (!userId) return false
  try {
    const result = await linkSubscription(userId, lang)
    return !!result.linked
  } catch (error) {
    console.warn('Unable to claim existing push subscription', error)
    return false
  }
}

export async function enablePushNotifications(userId, lang = 'en') {
  const support = getPushSupport()
  if (support !== 'supported') {
    return { ok: false, support, permission: 'unsupported' }
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, support, permission }
  }

  const registration = await ensureRegistration()
  let subscription = await registration.pushManager.getSubscription()

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })
  }

  const payload = subscription.toJSON()
  const keys = payload.keys || {}
  if (!payload.endpoint || !keys.p256dh || !keys.auth) {
    throw new Error('The browser did not return a complete push subscription.')
  }

  const { error } = await supabase.rpc('claim_push_subscription', {
    p_endpoint: payload.endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
    p_user_agent: navigator.userAgent,
    p_lang: lang === 'ar' ? 'ar' : 'en',
  })

  if (error) throw error
  return { ok: true, support, permission: 'granted', subscription }
}

export async function disablePushNotifications(userId) {
  const support = getPushSupport()
  if (support !== 'supported') return { ok: false, support }
  if (!userId) return { ok: false, support }

  const subscription = await getExistingSubscription()
  if (!subscription) return { ok: true, support }

  const endpoint = subscription.endpoint

  try {
    await subscription.unsubscribe()
  } catch (error) {
    console.warn('Unable to unsubscribe push subscription', error)
  }

  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)

  if (error) throw error
  return { ok: true, support }
}

export async function detachPushSubscription(userId) {
  if (!userId) return
  if (getPushSupport() !== 'supported') return

  const subscription = await getExistingSubscription()
  if (!subscription) return

  try {
    await supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', subscription.endpoint)
  } catch (error) {
    console.warn('Unable to detach push subscription on logout', error)
  }
}


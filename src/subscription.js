// ═══════════════════════════════════════════════════════════════
// SUBSCRIPTION / MEMBERSHIP HELPERS
// Single source of truth for reading a user's subscription fields.
// The schema stores snake_case (subscription_start/subscription_end/
// membership_tier) but legacy rows and auth metadata also carry
// camelCase (subscriptionStart/subscriptionEnd). Always resolve
// through these helpers so gating, banners and profile never disagree.
// ═══════════════════════════════════════════════════════════════

const DAY_MS = 24 * 60 * 60 * 1000

export function getSubscriptionDates(user) {
  if (!user) return { start: null, end: null }
  const start = user.subscription_start ?? user.subscriptionStart ?? null
  const end = user.subscription_end ?? user.subscriptionEnd ?? null
  return { start, end }
}

function toDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Resolve the user's membership state.
 * Returns:
 *   tier      'pro' | 'free'      — what the app should grant access to
 *   isPro     boolean
 *   status    'active' | 'expiring' | 'expired' | 'none'
 *   daysLeft  number | null       — negative when expired
 *   startDate Date | null
 *   endDate   Date | null
 */
export function getMembership(user) {
  const { start, end } = getSubscriptionDates(user)
  const startDate = toDate(start)
  const endDate = toDate(end)
  const now = new Date()

  const daysLeft = endDate ? Math.ceil((endDate - now) / DAY_MS) : null
  const withinWindow = endDate !== null && endDate >= now

  const explicitTier = user?.membership_tier ?? user?.membershipTier ?? null
  const tier = explicitTier || (withinWindow ? 'pro' : 'free')

  let status = 'none'
  if (endDate) {
    if (!withinWindow) status = 'expired'
    else if (daysLeft !== null && daysLeft <= 3) status = 'expiring'
    else status = 'active'
  }

  return {
    tier,
    isPro: tier === 'pro',
    status,
    daysLeft,
    startDate,
    endDate,
  }
}

/** Human label for the header chip / profile card. */
export function getMembershipLabel(membership, t = (s) => s) {
  switch (membership.status) {
    case 'active':
      return `${t('Pro')} · ${membership.daysLeft} ${t('days left')}`
    case 'expiring':
      return `${t('Pro')} · ${membership.daysLeft} ${t('days left')}`
    case 'expired':
      return t('Subscription expired')
    default:
      return membership.isPro ? t('Pro Member') : t('Free plan')
  }
}

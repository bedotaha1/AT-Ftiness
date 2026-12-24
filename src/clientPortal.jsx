import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { S, DietView, ExerciseView, ChecklistView, Btn } from './App'
import { useTranslation } from './translations.jsx'
import { supabase } from './supabaseClient'
import { getMembership, getSubscriptionDates } from './subscription'
import { LoadingView, EmptyState, ErrorBanner, useToast, useEscape } from './ui'
import {
  claimExistingPushSubscription,
  detachPushSubscription,
} from './pushNotifications'
import frontImg from './assets/front.png'
import sideImg from './assets/side.png'
import backImg from './assets/back.png'
import logoPremium from './assets/Neon _AT_ Fitness logo design.png'
import whatsappLogo from './assets/WhatsappLogoPNG.png'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'

// ═══════════════════════════════════════════════════════════════
// AVATAR HELPER
// ═══════════════════════════════════════════════════════════════
// Shared date formatter (components that define their own local
// version simply shadow this one).
function formatDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}
export function getInitials(name) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return parts[0][0]?.toUpperCase() || '?'
}

export function AvatarCircle({ user, size = 36, onClick, className = '' }) {
  const { t } = useTranslation();
  const initials = getInitials(user?.name)
  const hasPhoto = !!user?.avatar_url
  return (
    <button
      onClick={onClick}
      className={`flex-shrink-0 rounded-full flex items-center justify-center font-black overflow-hidden transition-all hover:ring-2 hover:ring-amber-400/50 ${className}`}
      style={{ width: size, height: size, background: hasPhoto ? 'transparent' : S.dark, color: S.amber, fontSize: size * 0.36 }}
    >
      {hasPhoto ? (
        <img src={user.avatar_url} alt={user.name} className="w-full h-full object-cover" />
      ) : initials}
    </button>
  )
}

const CLIENT_TAB_ALIASES = {
  nutrition: 'diet',
  diet: 'diet',
  training: 'training',
  daily: 'checklist',
  checkin: 'checklist',
  'daily-checkin': 'checklist',
  checklist: 'checklist',
  educate: 'educate',
  leaderboard: 'leaderboard',
  photos: 'photos',
  checkups: 'photos',
}

function getUrlTabRequest() {
  if (typeof window === 'undefined') return ''
  const params = new URLSearchParams(window.location.search)
  return (params.get('tab') || window.location.hash.replace(/^#/, '') || '').toLowerCase()
}

function getInitialClientTab() {
  return CLIENT_TAB_ALIASES[getUrlTabRequest()] || 'diet'
}

// ═══════════════════════════════════════════════════════════════
// CLIENT PORTAL — Root
// ═══════════════════════════════════════════════════════════════
export function ClientPortal({ user: initialUser, users, plans, plansLoading = false, onLogout }) {
  const { t, lang } = useTranslation()
  const { toast } = useToast()
  useEscape(() => setNotifOpen(false))
  const [tab, setTabState] = useState(getInitialClientTab)
  // Tab changes push a history entry so the browser Back button walks tabs
  // instead of leaving the app, and the URL always reflects the active tab.
  const setTab = useCallback((next) => {
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.get('tab') !== next) {
        url.searchParams.set('tab', next)
        window.history.pushState({ tab: next }, '', url)
      }
    } catch { /* ignore */ }
    setTabState(next)
  }, [])

  useEffect(() => {
    const onPopState = () => setTabState(getInitialClientTab())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  const focusCheckinOnMount = useRef(['daily', 'daily-checkin', 'checkin', 'checklist'].includes(getUrlTabRequest()))

  useEffect(() => {
    if (!focusCheckinOnMount.current) return
    const timer = setTimeout(() => {
      document.getElementById('daily-checkin')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 400)
    return () => clearTimeout(timer)
  }, [tab])

  const [user, setUser] = useState(initialUser)
  const plan = plans.find(plan => plan.id === user.id)
  const [profileOpen, setProfileOpen] = useState(false)
  const [renewOpen, setRenewOpen] = useState(false)
  // Resolves both snake_case (schema) and camelCase (legacy metadata) fields
  const membership = getMembership(user)
  const isProMember = membership.isPro

  // ─── Grocery List State ─────────────────────────────────────
  const [groceryOpen, setGroceryOpen] = useState(false)

  // ─── Chat State ────────────────────────────────────────────
  const [chatOpen, setChatOpen] = useState(false)
  const [chatHistory, setChatHistory] = useState([])
  const [chatMsg, setChatMsg] = useState('')
  const chatEndRef = useRef(null)

  // ─── Broadcasts State ──────────────────────────────────────
  const [broadcasts, setBroadcasts] = useState([])
  const [readIds, setReadIds] = useState([])

  // ─── Training Notices State ────────────────────────────────
  const [trainingNotices, setTrainingNotices] = useState([])
  const [readNoticeIds, setReadNoticeIds] = useState([])

  // ─── Checkins State ────────────────────────────────────────
  const [checkinEntries, setCheckinEntries] = useState([])
  const [checkinLoading, setCheckinLoading] = useState(true)

  // Re-link an existing browser push subscription after login / language change.
  useEffect(() => {
    if (!user?.id) return
    claimExistingPushSubscription(user.id, lang)
  }, [user?.id, lang])

  // Listen to this client's chat thread
  useEffect(() => {
    if (!user?.id) return
    let mounted = true
    const fetchMsgs = async () => {
      const { data } = await supabase.from('messages').select("*").eq('client_id', user.id).maybeSingle()
      if (mounted && data?.history) setChatHistory(data.history)
    }
    fetchMsgs()

    const sub = supabase.channel(`msg_client_${user.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `client_id=eq.${user.id}` }, payload => {
      if (payload.new?.history) setChatHistory(payload.new.history)
    }).subscribe()
    return () => { mounted = false; sub.unsubscribe() }
  }, [user?.id])

  // Listen to broadcasts
  useEffect(() => {
    let mounted = true
    const fetchBc = async () => {
      const { data } = await supabase.from('system').select("data").eq('id', 'broadcasts').maybeSingle()
      if (mounted && data?.data?.messages) setBroadcasts(data.data.messages)
    }
    fetchBc()

    const sub = supabase.channel('bc_client').on('postgres_changes', { event: '*', schema: 'public', table: 'system', filter: 'id=eq.broadcasts' }, payload => {
      if (payload.new?.data?.messages) setBroadcasts(payload.new.data.messages)
    }).subscribe()
    return () => { mounted = false; sub.unsubscribe() }
  }, [])

  // Load read announcements from user profile
  useEffect(() => {
    if (!user?.id) return
    const load = async () => {
      const { data } = await supabase.from('users').select("read_announcements").eq('id', user.id).maybeSingle()
      if (data?.read_announcements) setReadIds(data.read_announcements)
    }
    load()
  }, [user?.id])

  // Load training notices
  useEffect(() => {
    if (!user?.id) return
    const loadNotices = async () => {
      const { data: noticeRow } = await supabase.from('system').select('data').eq('id', 'training_notices').maybeSingle()
      const allNotices = noticeRow?.data?.notices || []
      setTrainingNotices(allNotices.filter(n => n.target_client_ids?.includes(user.id)))
      // load dismissed notice IDs from user profile
      const { data: userData } = await supabase.from('users').select('read_notice_ids').eq('id', user.id).maybeSingle()
      if (userData?.read_notice_ids) setReadNoticeIds(userData.read_notice_ids)
    }
    loadNotices()
  }, [user?.id])

  // Listen to this client's check-in history (real-time)
  useEffect(() => {
    if (!user?.id) return
    const fetchCheckins = async () => {
      const { data } = await supabase.from('checkins').select("entries").eq('id', user.id).maybeSingle()
      if (data?.entries) setCheckinEntries(data.entries)
      setCheckinLoading(false)
    }
    fetchCheckins()

    const sub = supabase.channel('checkin_client').on('postgres_changes', { event: '*', schema: 'public', table: 'checkins', filter: `id=eq.${user.id}` }, payload => {
      if (payload.new?.entries) setCheckinEntries(payload.new.entries)
    }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [user?.id])

  // ─── Weekly Streak Auto-Evaluation ────────────────────────
  useEffect(() => {
    if (!user?.id) return;
    
    const evaluateStreak = async () => {
      try {
        const lastEvalStr = user.last_streak_eval_date;
        const now = new Date();
        let shouldEvaluate = false;
        
        if (!lastEvalStr) {
          shouldEvaluate = true;
        } else {
          const lastEval = new Date(lastEvalStr);
          const diffDays = (now - lastEval) / (1000 * 60 * 60 * 24);
          if (diffDays >= 7) {
            shouldEvaluate = true;
          }
        }
        
        if (shouldEvaluate) {
          const sevenDaysAgo = new Date();
          sevenDaysAgo.setDate(now.getDate() - 7);
          
          const { data: sessions, error } = await supabase
            .from('training_sessions')
            .select('id')
            .eq('client_id', user.id)
            .gte('completed_at', sevenDaysAgo.toISOString())
            .lt('completed_at', now.toISOString());
            
          if (!error) {
            const sessionCount = sessions?.length || 0;
            const goal = user.weekly_workout_goal || 3;
            
            let newStreak = user.weekly_streak || 0;
            if (sessionCount >= goal) {
              newStreak += 1;
            } else {
              newStreak = 0;
            }
            
            await supabase.from('users').update({
              weekly_streak: newStreak,
              last_streak_eval_date: now.toISOString()
            }).eq('id', user.id);
            
            setUser(prev => ({ ...prev, weekly_streak: newStreak, last_streak_eval_date: now.toISOString() }));
          }
        }
      } catch (err) {
        console.error('Streak evaluation error:', err);
      }
    };
    
    evaluateStreak();
  }, [user?.id, user?.weekly_workout_goal, user?.weekly_streak, user?.last_streak_eval_date]);

  // Scroll chat to bottom
  useEffect(() => {
    if (chatOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [chatOpen, chatHistory])

  async function sendChatMsg() {
    if (!chatMsg.trim() || !user?.id) return
    const text = chatMsg.trim()
    const newMsg = {
      senderId: user.id,
      senderName: user.name || 'Client',
      text,
      timestamp: new Date().toISOString()
    }
    
    // Save to local state immediately for snappy UI
    const updatedHistory = [...chatHistory, newMsg]
    setChatHistory(updatedHistory)
    setChatMsg('')
    
    // Upsert into Supabase (if row is missing, creates it. If it exists, overwrites history)
    try {
      const { error } = await supabase.from('messages').upsert({
        client_id: user.id,
        history: updatedHistory,
        last_updated: new Date().toISOString()
      }, { onConflict: 'client_id' })
      if (error) throw error
    } catch (err) {
      console.error('Failed to send message:', err)
      // Roll back the optimistic bubble and restore the draft so it can be retried
      setChatHistory(prev => prev.filter(m => m.timestamp !== newMsg.timestamp))
      setChatMsg(text)
      toast(t('Message not sent. Check your connection and press send to retry.'), 'error')
    }
  }

  async function dismissBroadcast(bcId) {
    const newReadIds = [...readIds, bcId]
    setReadIds(newReadIds)
    await supabase.from('users').update({ read_announcements: newReadIds }).eq('id', user.id)
  }

  async function dismissTrainingNotice(noticeId) {
    const newReadNoticeIds = [...readNoticeIds, noticeId]
    setReadNoticeIds(newReadNoticeIds)
    await supabase.from('users').update({ read_notice_ids: newReadNoticeIds }).eq('id', user.id)
  }

  const unreadBroadcasts = broadcasts.filter(b => !readIds.includes(b.id))

  const formatTime = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    const now = new Date()
    const diffDays = Math.floor((now - d) / (1000 * 60 * 60 * 24))
    if (diffDays === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    if (diffDays === 1) return 'Yesterday'
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
  }

  async function handleLogout() {
    try {
      await detachPushSubscription(user?.id)
    } catch (logoutError) {
      console.warn('Unable to detach push subscription on logout', logoutError)
    }
    onLogout()
  }

  // Chat unread tracking — persisted per user in localStorage
  const chatReadKey = user?.id ? `atf_chat_read_${user.id}` : null
  const [lastReadTs, setLastReadTs] = useState(() => {
    try { return chatReadKey ? (localStorage.getItem(chatReadKey) || '') : '' } catch { return '' }
  })
  const unreadCount = chatHistory.filter(m =>
    m.senderId !== user?.id && (!lastReadTs || new Date(m.timestamp) > new Date(lastReadTs))
  ).length

  function markChatRead() {
    const now = new Date().toISOString()
    setLastReadTs(now)
    try { if (chatReadKey) localStorage.setItem(chatReadKey, now) } catch { /* storage full */ }
  }

  // ─── Photo Progression Logic ───────────────────────────────
  const hasAnyCheckins = checkinEntries.length > 0
  const lastCheckinDate = hasAnyCheckins ? new Date(checkinEntries[checkinEntries.length - 1].date) : null
  const daysSinceLastUpload = lastCheckinDate ? Math.floor((new Date() - lastCheckinDate) / (1000 * 60 * 60 * 24)) : null
  const canUpload = !hasAnyCheckins || daysSinceLastUpload >= 7
  const isOverdue = daysSinceLastUpload !== null && daysSinceLastUpload >= 7
  const daysUntilNextUpload = hasAnyCheckins && daysSinceLastUpload < 7 ? (7 - daysSinceLastUpload) : 0
  // For the new client flow — show onboarding ONLY if no plan AND no checkins.
  // Diet can be a weekly object keyed by day, so check content, not .length.
  const hasDietContent = (diet) => {
    if (!diet) return false
    if (Array.isArray(diet)) return diet.length > 0
    return Object.values(diet).some(d => Array.isArray(d) && d.length > 0)
  }
  const hasTrainingContent = (training) => Array.isArray(training) && training.length > 0
  const isNewClient = !plansLoading && (!plan || (!hasDietContent(plan.diet) && !hasTrainingContent(plan.training))) && !hasAnyCheckins && !checkinLoading

  // ─── Notification Center — collapses the old banner stack ────
  const [notifOpen, setNotifOpen] = useState(false)
  const notifSeenKey = user?.id ? `atf_notif_seen_${user.id}` : null
  const [seenNotifKeys, setSeenNotifKeys] = useState(() => {
    try { return notifSeenKey ? JSON.parse(localStorage.getItem(notifSeenKey) || '[]') : [] } catch { return [] }
  })

  // Derived notifications (check-up due, inactivity, coach AI tip)
  const lastWorkoutDate = user.last_workout_date ? new Date(user.last_workout_date) : new Date(user.created_at || new Date())
  const inactiveDays = Math.floor((new Date() - lastWorkoutDate) / (1000 * 60 * 60 * 24))
  const checkupDue = hasAnyCheckins && daysSinceLastUpload >= 7

  const aiTip = (() => {
    if (!checkinEntries || checkinEntries.length === 0) return null
    const latest = checkinEntries[checkinEntries.length - 1]
    if (!latest.habits) return null
    const daysSinceLogs = Math.floor((new Date() - new Date(latest.date)) / (1000 * 60 * 60 * 24))
    if (daysSinceLogs > 3) return null
    const { sleep, stress, diet } = latest.habits
    if (stress >= 8 || sleep <= 4) {
      return {
        key: 'recovery',
        icon: '🤖',
        tone: 'red',
        text: t("Coach AI: Your recent check-in indicates high stress or poor sleep. Consider a lighter session today to prioritize recovery."),
      }
    }
    if (diet >= 8 && sleep >= 7 && stress <= 4) {
      return {
        key: 'optimal',
        icon: '⚡',
        tone: 'green',
        text: t("Coach AI: Optimal recovery stats! You are primed to push hard and crush some personal records today! 🔥"),
      }
    }
    return null
  })()

  const notifItems = [
    ...unreadBroadcasts.map(bc => ({
      key: `bc_${bc.id}`,
      icon: '📢',
      title: bc.text,
      meta: `Coach · ${formatTime(bc.date)}`,
      onDismiss: () => dismissBroadcast(bc.id),
    })),
    ...trainingNotices.filter(n => !readNoticeIds.includes(n.id)).map(n => ({
      key: `notice_${n.id}`,
      icon: '🏋️',
      title: t('Your training plan has been updated'),
      body: n.message,
      action: { label: t('View Training →'), onClick: () => { setTab('training'); dismissTrainingNotice(n.id); setNotifOpen(false) } },
      onDismiss: () => dismissTrainingNotice(n.id),
    })),
    checkupDue ? {
      key: 'checkup',
      icon: '📸',
      title: t('Your weekly check-up is ready now.'),
      action: { label: t('Open Check Ups'), onClick: () => { setTab('photos'); setNotifOpen(false) } },
    } : null,
    (inactiveDays >= 4 && !isNewClient) ? {
      key: 'inactive',
      icon: '⚠️',
      title: t(`Whoops! You haven't logged a workout in ${inactiveDays} days. Time to crush it! 💪`),
      action: { label: t('Resume Training'), onClick: () => { setTab('training'); setNotifOpen(false) } },
    } : null,
    aiTip ? {
      key: `ai_${aiTip.key}`,
      icon: aiTip.icon,
      tone: aiTip.tone,
      title: aiTip.text,
    } : null,
  ].filter(Boolean)

  const notifCount = notifItems.filter(item => !seenNotifKeys.includes(item.key)).length

  function markNotifsSeen() {
    const keys = notifItems.map(i => i.key)
    setSeenNotifKeys(keys)
    try { if (notifSeenKey) localStorage.setItem(notifSeenKey, JSON.stringify(keys)) } catch { /* storage full */ }
  }

  const TABS = [
    { id: 'diet', icon: '🥗', label: 'Nutrition' },
    { id: 'training', icon: '💪', label: 'Training' },
    { id: 'checklist', icon: '✅', label: 'Daily' },
    { id: 'educate', icon: '📖', label: 'Educate' },
    { id: 'leaderboard', icon: '🏆', label: 'Leaderboard' },
    { id: 'photos', icon: '📸', label: 'Check Ups' },
  ]
  const visibleTabs = TABS

  return (
    <div
      className="min-h-screen flex flex-col relative overflow-hidden"
      style={{ background: S.bg, fontFamily: "'Outfit',sans-serif" }}
    >
      {/* Decorative background orbs — Sci-Fi Neon */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
        <div
          className="orb-float-1 absolute -top-40 -right-40 w-[700px] h-[700px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(245,158,11,0.2) 0%, transparent 70%)',
          }}
        />
        <div
          className="orb-float-2 absolute -bottom-60 -left-60 w-[800px] h-[800px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(16,185,129,0.15) 0%, transparent 70%)',
          }}
        />
        {/* Magenta Neon Orb */}
        <div
          className="orb-float-3 absolute top-1/3 -right-20 w-[500px] h-[500px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(255,0,255,0.25) 0%, transparent 70%)',
          }}
        />
        {/* Cyan Neon Orb */}
        <div
          className="orb-float-4 absolute bottom-1/4 left-1/4 w-[450px] h-[450px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(0,255,255,0.2) 0%, transparent 70%)',
          }}
        />
      </div>
      {/* Top header */}
      <div
        className="sticky top-0 z-40 flex-shrink-0"
        style={{ background: 'rgba(9, 9, 11, 0.8)', backdropFilter: 'blur(12px)', borderBottom: '1px solid rgba(255,255,255,0.05)', boxShadow: '0 4px 24px rgba(0,0,0,0.25)' }}
      >
        <div className="max-w-xl mx-auto flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <img src={logoPremium} alt="AT Fitness" className="h-8 w-auto filter drop-shadow-[0_0_8px_rgba(245,158,11,0.3)]" />
            <div className="h-4 w-[1px] bg-white/10 mx-1" />
            <div>
              <p className="font-black text-white text-[13px] leading-tight">
                {user.name}
              </p>
              <p className="text-zinc-500 text-xs">
                {user.goal || 'My Fitness Plan'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => { setNotifOpen(true); markNotifsSeen() }}
              className="relative w-9 h-9 rounded-full flex items-center justify-center bg-white/5 hover:bg-white/10 transition"
              aria-label={t("Notifications")}
            >
              <span className="text-base">🔔</span>
              {notifCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center shadow-lg">
                  {notifCount > 9 ? '9+' : notifCount}
                </span>
              )}
            </button>
            <AvatarCircle user={user} size={32} onClick={() => setProfileOpen(true)} />
            <div className="flex items-center gap-3">
              <button
                onClick={() => setProfileOpen(true)}
                className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 transition ${
                  membership.status === 'expired' ? 'border border-red-500/40'
                    : membership.status === 'expiring' ? 'border border-amber-500/40'
                    : membership.status === 'active' ? 'border border-emerald-500/30'
                    : 'border border-white/10'
                }`}
                title={t('View subscription details')}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    membership.status === 'expired' ? 'bg-red-400'
                      : membership.status === 'expiring' ? 'bg-amber-400 animate-pulse'
                      : membership.status === 'active' ? 'bg-green-400'
                      : 'bg-zinc-500'
                  }`}
                />
                <span className={`text-xs font-bold ${
                  membership.status === 'expired' ? 'text-red-400'
                    : membership.status === 'expiring' ? 'text-amber-400'
                    : membership.status === 'active' ? 'text-emerald-400'
                    : 'text-zinc-500'
                }`}>
                  {membership.status === 'active' && `${t("Pro")} · ${membership.daysLeft} ${t("days left")}`}
                  {membership.status === 'expiring' && `${t("Pro")} · ${membership.daysLeft} ${t("days left")}`}
                  {membership.status === 'expired' && t("Expired")}
                  {membership.status === 'none' && (membership.isPro ? t("Pro Member") : t("Free plan"))}
                </span>
              </button>
              <button
                onClick={handleLogout}
                className="text-zinc-400 hover:text-red-400 text-xs font-bold transition"
              >
                {t("Sign Out")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Profile Modal */}
      {profileOpen && (
        <ProfileModal
          user={user}
          onClose={() => setProfileOpen(false)}
          onUpdate={(updated) => setUser(prev => ({ ...prev, ...updated }))}
          onRenew={() => { setProfileOpen(false); setRenewOpen(true) }}
        />
      )}

      {/* Renew / Upgrade Sheet */}
      {renewOpen && (
        <RenewSheet user={user} onClose={() => setRenewOpen(false)} />
      )}

      {/* Notification Center Panel */}
      {notifOpen && (
        <div
          className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in"
          onClick={() => setNotifOpen(false)}
        >
          <div
            className="w-full max-w-md bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden animate-slide-up max-h-[75vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/6 flex-shrink-0">
              <h3 className="font-black text-white">🔔 {t("Notifications")}</h3>
              <button
                onClick={() => setNotifOpen(false)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {notifItems.length === 0 ? (
                <EmptyState
                  icon="🎉"
                  title={t("You're all caught up!")}
                  subtitle={t("Coach updates, reminders and tips will appear here.")}
                />
              ) : (
                notifItems.map(item => {
                  const isNew = !seenNotifKeys.includes(item.key)
                  return (
                    <div
                      key={item.key}
                      className={`rounded-xl border p-3.5 ${isNew ? 'bg-white/5 border-white/10' : 'bg-white/2 border-white/5'}`}
                    >
                      <div className="flex items-start gap-3">
                        <span className="text-lg flex-shrink-0 mt-0.5">{item.icon}</span>
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-bold leading-snug ${item.tone === 'red' ? 'text-red-400' : item.tone === 'green' ? 'text-emerald-400' : 'text-white'}`}>
                            {item.title}
                          </p>
                          {item.body && <p className="text-xs text-amber-400/90 mt-1 leading-snug">{item.body}</p>}
                          {item.meta && <p className="text-[10px] text-zinc-500 mt-1 font-bold">{item.meta}</p>}
                          {item.action && (
                            <button
                              onClick={item.action.onClick}
                              className="mt-2 text-[10px] font-black text-amber-500 uppercase tracking-wider hover:text-amber-400 transition"
                            >
                              {item.action.label}
                            </button>
                          )}
                        </div>
                        {isNew && <span className="w-2 h-2 rounded-full bg-amber-400 flex-shrink-0 mt-1.5" />}
                        {item.onDismiss && (
                          <button
                            onClick={item.onDismiss}
                            className="text-zinc-500 hover:text-white text-sm font-black flex-shrink-0 transition p-1"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
            {notifItems.some(i => i.onDismiss) && (
              <div className="px-5 py-3 border-t border-white/6 flex-shrink-0">
                <button
                  onClick={() => {
                    unreadBroadcasts.forEach(bc => dismissBroadcast(bc.id))
                    trainingNotices.filter(n => !readNoticeIds.includes(n.id)).forEach(n => dismissTrainingNotice(n.id))
                  }}
                  className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-bold transition"
                >
                  {t("Clear all")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subscription Disclaimer — only when action is needed (expiring/expired) */}
      {(() => {
        const { status, daysLeft } = membership;
        if (status !== 'expiring' && status !== 'expired') return null;
        const isExpired = status === 'expired';

        return (
          <div 
            className="flex-shrink-0 animate-slide-down overflow-hidden relative"
            style={{ 
              background: isExpired ? S.red : S.amber, 
              color: 'white',
              borderBottom: 'none'
            }}
          >
            <div className="max-w-xl mx-auto px-5 py-2.5 flex items-center justify-center gap-2 text-xs font-bold text-center relative z-10">
              <span>{isExpired ? '⚠️' : '📅'}</span>
              <span>
                {isExpired 
                  ? t('Your subscription has expired. Please contact your coach to renew.') 
                  : `${t('Subscription disclaimer:')} ${t('You have')} ${daysLeft} ${t('day')}${daysLeft === 1 ? '' : t('s')} ${t('remaining on your plan.')}`}
              </span>
            </div>
          </div>
        )
      })()}

      {/* Content */}
      <div className="flex-1 max-w-xl mx-auto w-full px-4 pt-5 pb-28 relative z-10">
        <style dangerouslySetInnerHTML={{ __html: `
          .glass-panel {
            background: rgba(9, 9, 11, 0.4) !important;
            backdrop-filter: blur(24px) !important;
            border-color: rgba(255, 255, 255, 0.08) !important;
          }
        `}} />
        <div>
          {isProMember && isNewClient ? (
            <div
              key="onboarding"
              className="animate-slide-up-fade"
            >
              <PhotoOnboarding userId={user.id} userName={user.name} />
            </div>
          ) : (
            <div
              key={tab}
              className="glass-panel rounded-3xl overflow-hidden animate-fade-in"
            >
              <div className="p-1">
                {isProMember && tab === 'diet' && (plansLoading
                  ? <LoadingView label={t("Loading your nutrition plan…")} rows={3} />
                  : <DietView plan={plan} />)}
                {isProMember && tab === 'training' && (plansLoading
                  ? <LoadingView label={t("Loading your training plan…")} rows={3} />
                  : <ExerciseView plan={plan} user={user} />)}
                {isProMember && tab === 'checklist' && (
                  <div className="space-y-4">
                    <WeeklyReportCard user={user} plan={plan} />
                    <ChecklistView user={user} />
                  </div>
                )}
                {tab === 'educate' && <EducateView isProMember={isProMember} />}
                {isProMember && tab === 'leaderboard' && <LeaderboardView userId={user.id} />}
                {isProMember && tab === 'photos' && (
                  <PhotoProgressionTab
                    userId={user.id}
                    userName={user.name}
                    entries={checkinEntries}
                    canUpload={canUpload}
                    isOverdue={isOverdue}
                    daysSinceLastUpload={daysSinceLastUpload}
                    daysUntilNextUpload={daysUntilNextUpload}
                  />
                )}
                {!isProMember && tab !== 'educate' && (
                  <ProLockedFeature
                    featureName={t(TABS.find(item => item.id === tab)?.label || 'this feature')}
                    onRenew={() => setRenewOpen(true)}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Grocery List Button — Bottom Left, only on Nutrition tab */}
      {isProMember && tab === 'diet' && plan?.diet && Object.keys(plan.diet).length > 0 && !isNewClient && (
        <button
          onClick={() => setGroceryOpen(true)}
          className="grocery-fab fixed bottom-24 left-5 z-40 flex items-center gap-2 px-4 py-3 rounded-full shadow-lg hover:scale-105 active:scale-95"
          style={{
            background: 'linear-gradient(135deg, #D97706, #F59E0B)',
            boxShadow: '0 4px 20px rgba(217,119,6,0.4)',
          }}
          title="Generate Grocery List"
        >
          <span className="text-lg">🛒</span>
          <span className="text-xs font-black text-white" style={{ fontFamily: "'Outfit',sans-serif" }}>{t("Grocery List")}</span>
        </button>
      )}

      {/* Grocery List Modal */}
      {groceryOpen && (
        <GroceryListModal
          plan={plan}
          onClose={() => setGroceryOpen(false)}
        />
      )}

      {/* Floating Chat Bubble */}
      {isProMember && <button
        onClick={() => {
          const next = !chatOpen
          setChatOpen(next)
          if (next) markChatRead()
        }}
        className={`fixed bottom-24 right-5 z-40 w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all active:scale-95 ${!chatOpen ? 'chat-fab-pulse' : ''}`}
        style={{ 
          background: chatOpen ? '#EF4444' : S.dark, 
          border: chatOpen ? 'none' : '1px solid rgba(34,211,238,0.5)'
        }}
      >
        <span className="text-2xl text-white">{chatOpen ? '✕' : '💬'}</span>
        {!chatOpen && unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center shadow-lg animate-scale-in">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>}

      {/* Chat Drawer */}
      {isProMember && chatOpen && (
        <div className="fixed bottom-40 right-5 z-40 w-80 sm:w-96 h-[28rem] bg-zinc-900 rounded-2xl shadow-2xl border border-white/6 flex flex-col overflow-hidden animate-slide-up"
             style={{ animationDuration: '0.2s' }}
        >
          {/* Chat Header */}
          <div className="px-4 py-3 flex-shrink-0 flex items-center gap-3" style={{ background: S.dark }}>
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black"
              style={{ background: S.amber, color: S.dark }}
            >
              AT
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-white">{t("AT Fitness Coach")}</p>
              <p className="text-[10px] text-zinc-500 font-bold">{t("Typically replies instantly")}</p>
            </div>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5" style={{ background: 'rgba(9, 9, 11, 0.95)' }}>
            {chatHistory.length === 0 && (
              <div className="text-center py-10 text-zinc-500">
                <p className="text-3xl mb-2">👋</p>
                <p className="font-bold text-xs">{t("Say hi to your coach!")}</p>
                <p className="text-[10px] mt-0.5">{t("Ask any question about your plan")}</p>
              </div>
            )}
            {chatHistory.map((msg, i) => {
              const isMe = msg.senderId === user?.id
              return (
                <div key={i} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 shadow-sm ${isMe ? 'rounded-br-md' : 'rounded-bl-md'}`}
                    style={{
                      background: isMe ? S.amber : 'rgba(255,255,255,0.05)',
                      color: isMe ? S.dark : 'white',
                      border: isMe ? 'none' : '1px solid rgba(255,255,255,0.08)'
                    }}
                  >
                    <p className="text-sm font-semibold whitespace-pre-wrap">{msg.text}</p>
                    <p className={`text-[9px] mt-1 ${isMe ? 'text-amber-800' : 'text-zinc-500'}`}>
                      {formatTime(msg.timestamp)}
                    </p>
                  </div>
                </div>
              )
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Input */}
          <div className="px-3 py-2.5 border-t border-white/6 bg-zinc-900 flex items-center gap-2 flex-shrink-0">
            <input
              type="text"
              value={chatMsg}
              onChange={e => setChatMsg(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && sendChatMsg()}
              className="flex-1 px-4 py-3 rounded-xl border border-white/10 bg-black/50 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 placeholder-zinc-400 transition"
              placeholder="Message your coach..."
            />
            <button
              onClick={sendChatMsg}
              disabled={!chatMsg.trim()}
              className="w-10 h-10 rounded-xl flex items-center justify-center font-black transition-all disabled:opacity-40"
              style={{ background: S.amber, color: S.dark }}
            >
              ➤
            </button>
          </div>
        </div>
      )}

      {/* Bottom nav */}
      <div
        className="fixed bottom-0 left-0 right-0 z-30"
        style={{ background: 'rgba(9, 9, 11, 0.85)', backdropFilter: 'blur(12px)', borderTop: '1px solid rgba(255,255,255,0.05)', boxShadow: '0 -4px 20px rgba(0,0,0,0.3)' }}
      >
        <div className="max-w-xl mx-auto flex px-4 py-2">
          {visibleTabs.map(tb => (
            <button
              key={tb.id}
              onClick={() => setTab(tb.id)}
              className="flex-1 flex flex-col items-center gap-0.5 pt-2 pb-1.5 rounded-xl transition-all"
            >
              <span
                className={`text-xl transition-transform duration-150 ${tab === tb.id ? 'scale-110' : 'scale-100'}`}
              >
                {tb.icon}
              </span>
              <span
                className={`text-xs font-black transition-colors ${tab === tb.id ? '' : 'text-zinc-500'}`}
                style={tab === tb.id ? { color: S.amber } : {}}
              >
                {t(tb.label)}
              </span>
              {tab === tb.id && (
                <span
                  className="w-4 h-0.5 rounded-full"
                  style={{ background: S.amber }}
                />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// GYROSCOPE CARD — 3D tilt on hover
// ═══════════════════════════════════════════════════════════════
function ProLockedFeature({ featureName, onRenew }) {
  const { t } = useTranslation()
  const whatsappMessage = encodeURIComponent('I want to be a PRO Member, tell me more !')
  const whatsappUrl = `https://wa.me/201066278569?text=${whatsappMessage}`

  return (
    <div className="relative min-h-[calc(100vh-190px)] overflow-hidden rounded-[22px] border border-rose-400/18 bg-zinc-950">
      <div className="absolute inset-0 opacity-80 blur-[2px]">
        <div className="h-28 border-b border-white/5 bg-rose-400/7 px-5 py-4">
          <div className="h-4 w-32 rounded bg-white/10 mb-4" />
          <div className="grid grid-cols-3 gap-3">
            <div className="h-16 rounded-xl bg-amber-500/15 border border-amber-500/20" />
            <div className="h-16 rounded-xl bg-rose-400/10 border border-rose-300/14" />
            <div className="h-16 rounded-xl bg-white/5 border border-white/10" />
          </div>
        </div>
        <div className="p-5 space-y-3">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="rounded-2xl border border-white/6 bg-rose-950/18 p-4">
              <div className="h-3 w-1/2 rounded bg-white/10 mb-3" />
              <div className="h-2 w-full rounded bg-white/5 mb-2" />
              <div className="h-2 w-2/3 rounded bg-amber-500/10" />
            </div>
          ))}
        </div>
      </div>

      <div className="absolute inset-0 bg-gradient-to-br from-rose-950/55 via-black/72 to-amber-950/55" />

      <div className="relative z-10 flex min-h-[calc(100vh-190px)] items-center justify-center p-6 text-center">
        <div className="w-full max-w-sm rounded-3xl border border-rose-300/20 bg-black/60 p-6 shadow-2xl shadow-rose-500/8 backdrop-blur-xl">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-300/22 bg-rose-400/12 text-3xl">
            🔒
          </div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-amber-300">{t(featureName)}</p>
          <h3 className="mb-2 text-2xl font-black text-white">{t("Pro members only")}</h3>
          <p className="mb-3 text-sm font-bold leading-relaxed text-rose-100">
            {t("You have to be a Pro member to access this feature.")}
          </p>
          <p className="mb-5 text-sm font-black text-amber-300">{t("Contact C/Abdelrahman")}</p>
          {onRenew && (
            <button
              onClick={onRenew}
              className="mb-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-black text-zinc-900 shadow-lg shadow-amber-500/25 transition hover:bg-amber-400 active:scale-95"
            >
              💳 {t('Renew now')}
            </button>
          )}
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300/25 bg-emerald-400/15 px-4 py-3 text-sm font-black text-emerald-50 shadow-lg shadow-emerald-500/10 backdrop-blur-xl transition hover:bg-emerald-400/25 hover:border-emerald-200/40 active:scale-95"
          >
            <img src={whatsappLogo} alt="" className="h-9 w-9 rounded-full object-cover drop-shadow-[0_0_12px_rgba(34,197,94,0.28)]" />
            {t("WhatsApp")}
          </a>
        </div>
      </div>
    </div>
  )
}

function GyroCard({ image, label, delay }) {
  const { t } = useTranslation();
  const cardRef = useRef(null)

  function tiltTo(clientX, clientY) {
    const el = cardRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const centerX = rect.width / 2
    const centerY = rect.height / 2
    // Max rotation of 25 degrees for obvious effect
    const rotateY = ((x - centerX) / centerX) * 25
    const rotateX = ((centerY - y) / centerY) * 25
    el.querySelector('.gyro-card-inner').style.setProperty('--ry', `${rotateY}deg`)
    el.querySelector('.gyro-card-inner').style.setProperty('--rx', `${rotateX}deg`)
  }

  function handleMouseMove(e) {
    tiltTo(e.clientX, e.clientY)
  }

  function handleTouchMove(e) {
    const touch = e.touches?.[0]
    if (touch) tiltTo(touch.clientX, touch.clientY)
  }

  function handleMouseLeave() {
    const el = cardRef.current
    if (!el) return
    el.querySelector('.gyro-card-inner').style.setProperty('--ry', '0deg')
    el.querySelector('.gyro-card-inner').style.setProperty('--rx', '0deg')
  }

  return (
    <div
      ref={cardRef}
      className="gyro-card animate-slide-up"
      style={{ animationFillMode: 'both', animationDelay: `${delay}s` }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleMouseLeave}
      onTouchCancel={handleMouseLeave}
    >
      <div className="gyro-card-inner rounded-3xl overflow-hidden border border-white/6 glass-panel relative">
        <div className="gyro-shine rounded-3xl" />
        <img
          src={image}
          alt={label}
          className="w-full h-72 object-contain bg-transparent p-2"
          draggable={false}
        />
        <div className="py-3 px-4 text-center border-t border-white/4" style={{ background: 'rgba(9, 9, 11, 0.2)' }}>
          <p className="text-sm font-black tracking-wider uppercase" style={{ color: S.amber }}>{label}</p>
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PHOTO ONBOARDING — New client upload flow
// ═══════════════════════════════════════════════════════════════
function PhotoOnboarding({ userId, userName }) {
  const { toast } = useToast()
  const { t } = useTranslation();
  const [photos, setPhotos] = useState({ front: null, side: null, back: null })
  const [previews, setPreviews] = useState({ front: null, side: null, back: null })
  const [weight, setWeight] = useState('')
  const [chest, setChest] = useState('')
  const [waist, setWaist] = useState('')
  const [hips, setHips] = useState('')
  const [arms, setArms] = useState('')
  const [thighs, setThighs] = useState('')
  const [uploading, setUploading] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  function handleFile(key, e) {
    const file = e.target.files[0]
    if (!file) return
    setPhotos(prev => ({ ...prev, [key]: file }))
    setPreviews(prev => ({ ...prev, [key]: URL.createObjectURL(file) }))
  }

  async function handleSubmit() {
    if (!photos.front || !photos.side || !photos.back || !weight) return
    setUploading(true)
    try {
      const uploadPhoto = async (file, view) => {
        const ext = file.name.split(".").pop() || 'jpg'
        const fileName = `${userId}_initial_${view}_${Date.now()}.${ext}`
        const { error } = await supabase.storage.from('checkin-photos').upload(fileName, file)
        if (error) throw error
        return supabase.storage.from('checkin-photos').getPublicUrl(fileName).data.publicUrl
      }

      const frontUrl = await uploadPhoto(photos.front, 'front')
      const sideUrl = await uploadPhoto(photos.side, 'side')
      const backUrl = await uploadPhoto(photos.back, 'back')

      const checkinData = {
        date: new Date().toISOString(),
        photos: {
          front: frontUrl,
          side: sideUrl,
          back: backUrl
        },
        weight: Number(weight),
        measurements: {
          chest: Number(chest) || null,
          waist: Number(waist) || null,
          hips: Number(hips) || null,
          arms: Number(arms) || null,
          thighs: Number(thighs) || null
        },
        type: 'initial'
      }
      
      const { data: existing } = await supabase.from('checkins').select("entries").eq('id', userId).maybeSingle()
      if (existing) {
        await supabase.from('checkins').update({ entries: [...(existing.entries || []), checkinData] }).eq('id', userId)
      } else {
        await supabase.from('checkins').insert({ id: userId, entries: [checkinData] })
      }
      
      setSubmitted(true)
    } catch (err) {
      console.error('Error submitting photos:', err)
      toast(t("Failed to upload photos. Check your connection and try again."), 'error')
    }
    setUploading(false)
  }

  if (submitted) {
    return (
      <div className="text-center py-16 animate-scale-in">
        <div className="w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-6" style={{ background: S.green + '20' }}>
          <span className="text-4xl">✅</span>
        </div>
        <h2 className="text-2xl font-black text-white mb-3">{t("Thank You for Uploading!")}</h2>
        <p className="text-sm text-zinc-400 max-w-sm mx-auto leading-relaxed mb-4">
          Coach <strong>Abdelrahman</strong> {t("will plan your personalized exercise plan and diet plan for you.")}
        </p>
        <div className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-slate-900 text-white mb-4">
          <span className="text-lg">⏳</span>
          <span className="text-sm font-black">{t("It usually takes about 1–2 Days")}</span>
        </div>
        <p className="text-xs text-zinc-500 max-w-xs mx-auto">
          {t("We will notify you on")} <strong className="text-green-600">{t("WhatsApp")}</strong> {t("when your plan is assigned. Stay tuned! 💪")}
        </p>
      </div>
    )
  }

  const uploadItems = [
    { key: 'front', label: 'Front View', icon: '🧍' },
    { key: 'side', label: 'Side View', icon: '🧍‍♂️' },
    { key: 'back', label: 'Back View', icon: '🔄' },
  ]

  const allUploaded = previews.front && previews.side && previews.back
  const canSubmit = allUploaded && Number(weight) > 0

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="text-center animate-fade-in">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full mb-4" style={{ background: S.amberBg, border: `1px solid ${S.amberBdr}` }}>
          <span className="text-sm">📸</span>
          <span className="text-xs font-black uppercase tracking-widest" style={{ color: S.amber }}>{t("Get Started")}</span>
        </div>
        <h2 className="text-2xl font-black text-white mb-2">Welcome, {userName}!</h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto leading-relaxed">
          {t("Upload your progress photos to get started. Use the reference images below to send")} <strong>{t("3 photos")}</strong> {t("— one from the")} <strong>{t("Front")}</strong>{t(", one from the")} <strong>{t("Side")}</strong>{t(", and one from the")} <strong>{t("Back")}</strong>.
        </p>
      </div>

      {/* Reference Images with Gyroscope Effect */}
      <div>
        <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold text-center mb-4">Reference Poses — Hover to interact</p>
        <div className="grid grid-cols-3 gap-4">
          <GyroCard image={frontImg} label={t("Front")} delay={0.1} />
          <GyroCard image={sideImg} label={t("Side")} delay={0.2} />
          <GyroCard image={backImg} label={t("Back")} delay={0.3} />
        </div>
      </div>

      {/* Body Stats Form */}
      <div className="space-y-4">
        <div className="bg-zinc-900/70 rounded-2xl border border-white/6 p-4">
          <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3">{t("Starting Weight")}</p>
          <input
            type="number"
            min="0"
            step="0.1"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="Enter your current weight (kg)"
            className="w-full px-4 py-3 rounded-xl border border-white/10 bg-black/40 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 placeholder-zinc-500 transition"
          />
        </div>

        <div className="bg-zinc-900/70 rounded-2xl border border-white/6 p-4">
          <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3">{t("Body Measurements (cm)")}</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label: 'Chest', value: chest, setter: setChest },
              { label: 'Waist', value: waist, setter: setWaist },
              { label: 'Hips', value: hips, setter: setHips },
              { label: 'Arms', value: arms, setter: setArms },
              { label: 'Thighs', value: thighs, setter: setThighs },
            ].map(m => (
              <div key={m.label} className="relative">
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={m.value}
                  onChange={(e) => m.setter(e.target.value)}
                  placeholder={m.label}
                  className="w-full px-4 py-3 pr-8 rounded-xl border border-white/10 bg-black/40 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 placeholder-zinc-500 transition"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-amber-500">cm</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Upload Panels */}
      <div className="space-y-4">
        <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold text-center">{t("Upload Your Photos")}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {uploadItems.map((item, i) => (
            <label
              key={item.key}
              className={`photo-drop-zone p-4 text-center cursor-pointer animate-slide-up ${previews[item.key] ? 'has-photo' : ''}`}
              style={{ animationFillMode: 'both', animationDelay: `${0.4 + i * 0.1}s` }}
            >
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFile(item.key, e)}
              />
              {previews[item.key] ? (
                <div>
                  <img src={previews[item.key]} alt={item.label} className="w-full h-40 object-cover rounded-xl mb-3" />
                  <p className="text-xs font-black" style={{ color: S.amber }}>✓ {item.label}</p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">{t("Tap to change")}</p>
                </div>
              ) : (
                <div className="py-6">
                  <p className="text-3xl mb-2">{item.icon}</p>
                  <p className="text-sm font-black text-zinc-300">{item.label}</p>
                  <p className="text-[10px] text-zinc-500 mt-1">{t("Tap to upload")}</p>
                </div>
              )}
            </label>
          ))}
        </div>
      </div>

      {/* Submit Button */}
      <div className="text-center animate-slide-up" style={{ animationFillMode: 'both', animationDelay: '0.7s' }}>
        <button
          onClick={handleSubmit}
          disabled={!canSubmit || uploading}
          className="px-8 py-3.5 rounded-2xl text-sm font-black shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:scale-105 active:scale-95"
          style={{ background: allUploaded ? S.amber : '#D6D3D1', color: allUploaded ? S.dark : '#A8A29E' }}
        >
          {uploading ? '⏳ Submitting...' : '📸 Submit Progress Photos'}
        </button>
        {!canSubmit && (
          <p className="text-[10px] text-zinc-500 mt-2 font-bold">
            {t("Add all 3 photos and your weight to continue (measurements are optional)")}
          </p>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PHOTO PROGRESSION TAB — Monthly upload cycle
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// BODY TRENDS — weight & measurement charts from check-up entries
// ═══════════════════════════════════════════════════════════════
function BodyTrends({ entries }) {
  const { t } = useTranslation()
  const points = [...(entries || [])]
    .filter(e => e && e.date)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map(e => ({
      date: new Date(e.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      weight: Number(e.weight) || null,
      chest: Number(e.measurements?.chest) || null,
      waist: Number(e.measurements?.waist) || null,
      hips: Number(e.measurements?.hips) || null,
      arms: Number(e.measurements?.arms) || null,
      thighs: Number(e.measurements?.thighs) || null,
    }))

  if (points.length < 2) return null

  const first = points[0]
  const last = points[points.length - 1]
  const diff = (a, b) => (a && b ? (b - a) : null)
  const fmt = (v, unit) => (v === null ? '—' : `${v > 0 ? '+' : ''}${Number(v.toFixed(1))}${unit}`)
  const weightChange = diff(first.weight, last.weight)
  const waistChange = diff(first.waist, last.waist)
  const armsChange = diff(first.arms, last.arms)

  const chartTip = {
    background: '#18181B',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 12,
    color: '#FAFAFA',
    fontSize: 12,
  }

  return (
    <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5 space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <h3 className="font-black text-white">📈 {t("Your Trends")}</h3>
        <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">
          {points.length} {t("check-ups")}
        </span>
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: t("Weight"), value: last.weight ? `${last.weight} kg` : '—', change: fmt(weightChange, ' kg'), good: weightChange === null ? null : weightChange <= 0 },
          { label: t("Waist"), value: last.waist ? `${last.waist} cm` : '—', change: fmt(waistChange, ' cm'), good: waistChange === null ? null : waistChange <= 0 },
          { label: t("Arms"), value: last.arms ? `${last.arms} cm` : '—', change: fmt(armsChange, ' cm'), good: armsChange === null ? null : armsChange >= 0 },
        ].map((tile, i) => (
          <div key={i} className="bg-white/3 border border-white/6 rounded-xl p-3 text-center">
            <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest">{tile.label}</p>
            <p className="text-white font-black text-sm mt-1">{tile.value}</p>
            {tile.change !== '—' && (
              <p className={`text-[10px] font-bold mt-0.5 ${tile.good ? 'text-emerald-400' : 'text-red-400'}`}>
                {tile.change} {t("since start")}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Weight chart */}
      <div>
        <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-2">{t("Body weight (kg)")}</p>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 5, right: 8, bottom: 0, left: -18 }}>
              <XAxis dataKey="date" tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis domain={['dataMin - 1', 'dataMax + 1']} tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTip} />
              <Line type="monotone" dataKey="weight" stroke="#F59E0B" strokeWidth={2.5} dot={{ r: 3, fill: '#F59E0B' }} connectNulls name={t("Weight")} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Measurements chart */}
      <div>
        <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-2">{t("Measurements (cm)")}</p>
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 5, right: 8, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis dataKey="date" tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis domain={['dataMin - 2', 'dataMax + 2']} tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTip} />
              <Legend wrapperStyle={{ fontSize: 10 }} />
              <Line type="monotone" dataKey="waist" stroke="#22D3EE" strokeWidth={2} dot={false} connectNulls />
              <Line type="monotone" dataKey="chest" stroke="#10B981" strokeWidth={2} dot={false} connectNulls />
              <Line type="monotone" dataKey="hips" stroke="#F472B6" strokeWidth={2} dot={false} connectNulls />
              <Line type="monotone" dataKey="arms" stroke="#F59E0B" strokeWidth={2} dot={false} connectNulls />
              <Line type="monotone" dataKey="thighs" stroke="#A78BFA" strokeWidth={2} dot={false} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PHOTO VIEWER — fullscreen view + side-by-side comparison
// ═══════════════════════════════════════════════════════════════
function PhotoViewerModal({ entries, index, onClose, onNavigate }) {
  const { t } = useTranslation()
  useEscape(onClose)
  const [view, setView] = useState('front')
  const [compare, setCompare] = useState(false)
  const [compareIndex, setCompareIndex] = useState(Math.max(0, index - 1))

  const list = [...(entries || [])].reverse() // newest first, same order as the timeline
  const entry = list[index]
  if (!entry) return null

  const VIEWS = [
    { id: 'front', label: t("Front") },
    { id: 'side', label: t("Side") },
    { id: 'back', label: t("Back") },
  ]

  return createPortal(
    <div
      className="fixed inset-0 z-[250] flex flex-col bg-black/95 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 flex-shrink-0" onClick={e => e.stopPropagation()}>
        <div>
          <p className="text-white font-black">{formatDate(entry.date)}</p>
          <p className="text-zinc-500 text-xs font-bold">
            {entry.type === 'initial' ? t("Initial Photos") : t("Weekly Check-Up")}
            {entry.weight ? ` · ${entry.weight} kg` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCompare(c => !c)}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition ${compare ? 'bg-amber-500 text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'}`}
          >
            ⇄ {t("Compare")}
          </button>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
          >
            ✕
          </button>
        </div>
      </div>

      {/* View toggle */}
      {!compare && (
        <div className="flex justify-center gap-2 pb-3 flex-shrink-0" onClick={e => e.stopPropagation()}>
          {VIEWS.map(v => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${view === v.id ? 'bg-amber-500 text-slate-900' : 'bg-white/10 text-zinc-300 hover:bg-white/20'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {/* Image area */}
      <div className="flex-1 flex items-center justify-center px-4 pb-4 min-h-0" onClick={e => e.stopPropagation()}>
        {compare ? (
          <div className="w-full max-w-4xl grid grid-cols-2 gap-3 h-full">
            {[index, compareIndex].map((idx, col) => {
              const e = list[idx]
              return (
                <div key={col} className="flex flex-col min-h-0">
                  <select
                    value={idx}
                    onChange={ev => {
                      const next = Number(ev.target.value)
                      if (col === 0) onNavigate(next)
                      else setCompareIndex(next)
                    }}
                    className="mb-2 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-white text-xs font-bold focus:outline-none"
                  >
                    {list.map((en, i) => (
                      <option key={i} value={i}>
                        {formatDate(en.date)}{en.weight ? ` · ${en.weight} kg` : ''}
                      </option>
                    ))}
                  </select>
                  <div className="flex-1 rounded-2xl overflow-hidden bg-zinc-900 border border-white/10 flex items-center justify-center min-h-0">
                    {e?.photos?.[view] ? (
                      <img src={e.photos[view]} alt="" className="max-w-full max-h-full object-contain" />
                    ) : (
                      <div className="text-zinc-600 text-sm">—</div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="max-w-lg w-full">
            <div className="rounded-2xl overflow-hidden bg-zinc-900 border border-white/10 flex items-center justify-center" style={{ maxHeight: '65vh' }}>
              {entry.photos?.[view] ? (
                <img src={entry.photos[view]} alt={view} className="max-w-full max-h-[65vh] object-contain" />
              ) : (
                <div className="text-zinc-600 text-sm py-20">{t("No photo for this angle")}</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Navigation */}
      {!compare && (
        <div className="flex items-center justify-center gap-4 pb-6 flex-shrink-0" onClick={e => e.stopPropagation()}>
          <button
            onClick={() => onNavigate(Math.min(list.length - 1, index + 1))}
            disabled={index >= list.length - 1}
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-bold transition disabled:opacity-30"
          >
            ← {t("Older")}
          </button>
          <span className="text-zinc-500 text-xs font-bold">{index + 1} / {list.length}</span>
          <button
            onClick={() => onNavigate(Math.max(0, index - 1))}
            disabled={index <= 0}
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-bold transition disabled:opacity-30"
          >
            {t("Newer")} →
          </button>
        </div>
      )}
    </div>,
    document.body
  )
}

function PhotoProgressionTab({ userId, userName, entries, canUpload, isOverdue, daysSinceLastUpload, daysUntilNextUpload }) {
  const { toast } = useToast()
  const { t } = useTranslation();
  const [photos, setPhotos] = useState({ front: null, side: null, back: null })
  const [previews, setPreviews] = useState({ front: null, side: null, back: null })
  const [weight, setWeight] = useState('')
  const [chest, setChest] = useState('')
  const [waist, setWaist] = useState('')
  const [hips, setHips] = useState('')
  const [arms, setArms] = useState('')
  const [thighs, setThighs] = useState('')
  const [sleep, setSleep] = useState(5)
  const [stress, setStress] = useState(5)
  const [diet, setDiet] = useState(5)
  const [uploading, setUploading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [viewerIndex, setViewerIndex] = useState(null)

  function handleFile(key, e) {
    const file = e.target.files[0]
    if (!file) return
    setPhotos(prev => ({ ...prev, [key]: file }))
    setPreviews(prev => ({ ...prev, [key]: URL.createObjectURL(file) }))
  }

  async function handleSubmit() {
    if (!photos.front || !photos.side || !photos.back || !weight) return
    setUploading(true)
    try {
      const uploadPhoto = async (file, view) => {
        const ext = file.name.split(".").pop() || 'jpg'
        const fileName = `${userId}_checkin_${view}_${Date.now()}.${ext}`
        const { error } = await supabase.storage.from('checkin-photos').upload(fileName, file)
        if (error) throw error
        return supabase.storage.from('checkin-photos').getPublicUrl(fileName).data.publicUrl
      }

      const frontUrl = await uploadPhoto(photos.front, 'front')
      const sideUrl = await uploadPhoto(photos.side, 'side')
      const backUrl = await uploadPhoto(photos.back, 'back')

      const checkinData = {
        date: new Date().toISOString(),
        photos: {
          front: frontUrl,
          side: sideUrl,
          back: backUrl
        },
        weight: Number(weight),
        measurements: {
          chest: Number(chest) || null,
          waist: Number(waist) || null,
          hips: Number(hips) || null,
          arms: Number(arms) || null,
          thighs: Number(thighs) || null
        },
        habits: {
          sleep: Number(sleep),
          stress: Number(stress),
          diet: Number(diet)
        },
        type: 'checkin'
      }

      const { data: existing } = await supabase.from('checkins').select("entries").eq('id', userId).maybeSingle()
      if (existing) {
        await supabase.from('checkins').update({ entries: [...(existing.entries || []), checkinData] }).eq('id', userId)
      } else {
        await supabase.from('checkins').insert({ id: userId, entries: [checkinData] })
      }
      
      setSubmitted(true)
      setWeight("")
      setChest("")
      setWaist("")
      setHips('')
      setArms('')
      setThighs('')
    } catch (err) {
      console.error('Error submitting photos:', err)
      toast(t("Failed to upload your weekly check-up. Check your connection and try again."), 'error')
    }
    setUploading(false)
  }

  const formatDate = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  const uploadItems = [
    { key: 'front', label: 'Front View', icon: '🧍' },
    { key: 'side', label: 'Side View', icon: '🧍‍♂️' },
    { key: 'back', label: 'Back View', icon: '🔄' },
  ]

  const allUploaded = previews.front && previews.side && previews.back
  const canSubmit = allUploaded && Number(weight) > 0

  if (submitted) {
    return (
      <div className="text-center py-16 animate-scale-in">
        <div className="w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-6" style={{ background: S.green + '20' }}>
          <span className="text-4xl">✅</span>
        </div>
        <h2 className="text-2xl font-black text-white mb-3">{t("Check-Up Submitted!")}</h2>
        <p className="text-sm text-zinc-400 max-w-xs mx-auto">
          Great job, {userName}. Your weekly photos and weight have been saved for your coach to review.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Status Card */}
      <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6 text-center animate-fade-in">
        <p className="text-4xl mb-3">{canUpload ? '📸' : '⏳'}</p>
        {canUpload ? (
          <>
            <h2 className="text-xl font-black text-white mb-1">
              {isOverdue ? 'Weekly Check-Up Ready' : 'Time for Your Check-Up'}
            </h2>
            <p className="text-sm text-zinc-400">
              {daysSinceLastUpload === null
                ? 'Upload your photos as they are and add your current weight to start tracking.'
                : isOverdue
                  ? 'Your weekly check-up is ready now.'
                  : `It has been ${daysSinceLastUpload} day(s) since your last check-up. Upload your photos as they are and add your current weight.`}
            </p>
          </>
        ) : (
          <>
            <h2 className="text-xl font-black text-white mb-1">{t("You're All Caught Up!")}</h2>
            <p className="text-sm text-zinc-400">
              {t("Your next weekly check-up will be available in")} <strong style={{ color: S.amber }}>{daysUntilNextUpload} day(s)</strong>
            </p>
            <div className="mt-4 w-full bg-white/5 rounded-full h-2.5 max-w-xs mx-auto">
              <div
                className="h-2.5 rounded-full transition-all"
                style={{
                  width: `${Math.min(100, ((7 - daysUntilNextUpload) / 7) * 100)}%`,
                  background: S.amber
                }}
              />
            </div>
            <p className="text-[10px] text-zinc-500 mt-2 font-bold">
              {7 - daysUntilNextUpload} of 7 days completed
            </p>
          </>
        )}
      </div>

      {/* Upload Form (only if canUpload) */}
      {canUpload && (
        <div className="space-y-4 animate-slide-up">
          {/* Reference Images */}
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold text-center mb-4">{t("Reference Poses")}</p>
            <div className="grid grid-cols-3 gap-3">
              <GyroCard image={frontImg} label={t("Front")} delay={0.1} />
              <GyroCard image={sideImg} label={t("Side")} delay={0.2} />
              <GyroCard image={backImg} label={t("Back")} delay={0.3} />
            </div>
          </div>

          <div className="bg-zinc-900/70 rounded-2xl border border-white/6 p-4">
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3">{t("Weekly Stats")}</p>
            <div className="space-y-4">
              <input
                type="number"
                min="0"
                step="0.1"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="Current weight (kg)"
                className="w-full px-4 py-3 rounded-xl border border-white/10 bg-black/40 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 placeholder-zinc-500 transition"
              />
              
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: 'Chest', value: chest, setter: setChest },
                  { label: 'Waist', value: waist, setter: setWaist },
                  { label: 'Hips', value: hips, setter: setHips },
                  { label: 'Arms', value: arms, setter: setArms },
                  { label: 'Thighs', value: thighs, setter: setThighs },
                ].map(m => (
                  <div key={m.label} className="relative">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={m.value}
                      onChange={(e) => m.setter(e.target.value)}
                      placeholder={m.label}
                      className="w-full px-4 py-3 pr-8 rounded-xl border border-white/10 bg-black/40 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 placeholder-zinc-500 transition"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-amber-500">cm</span>
                  </div>
                ))}
              </div>

              {/* Advanced Habits Trackers */}
              <div className="pt-4 mt-2 border-t border-white/10 space-y-5">
                {[
                  { label: t('Sleep Quality'), value: sleep, setter: setSleep, icon: '🛌', left: 'Poor', right: 'Excellent', color: 'blue' },
                  { label: t('Stress Levels'), value: stress, setter: setStress, icon: '🤯', left: 'Calm', right: 'High', color: 'red' },
                  { label: t('Diet Adherence'), value: diet, setter: setDiet, icon: '🥗', left: 'Off Track', right: 'Perfect', color: 'green' },
                ].map(s => (
                  <div key={s.label}>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-bold text-zinc-300">{s.icon} {s.label}</span>
                      <span className="text-xs font-black" style={{ color: s.color === 'blue' ? '#60A5FA' : s.color === 'red' ? '#F87171' : '#34D399' }}>{s.value}/10</span>
                    </div>
                    <input 
                      type="range" min="1" max="10" step="1" 
                      value={s.value} onChange={(e) => s.setter(e.target.value)}
                      className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-black/50 accent-amber-500"
                    />
                    <div className="flex justify-between text-[9px] font-bold text-zinc-500 uppercase tracking-widest mt-1">
                      <span>{s.left}</span>
                      <span>{s.right}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Upload Panels */}
          <div className="space-y-3">
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold text-center">{t("Upload Your Photos")}</p>
            <p className="text-center text-xs text-zinc-500">{t("Your original files are uploaded without modification.")}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {uploadItems.map((item, i) => (
                <label
                  key={item.key}
                  className={`photo-drop-zone p-4 text-center cursor-pointer animate-slide-up ${previews[item.key] ? 'has-photo' : ''}`}
                  style={{ animationFillMode: 'both', animationDelay: `${0.4 + i * 0.1}s` }}
                >
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFile(item.key, e)} />
                  {previews[item.key] ? (
                    <div>
                      <img src={previews[item.key]} alt={item.label} className="w-full h-40 object-cover rounded-xl mb-2" />
                      <p className="text-xs font-black" style={{ color: S.amber }}>✓ {item.label}</p>
                    </div>
                  ) : (
                    <div className="py-6">
                      <p className="text-3xl mb-2">{item.icon}</p>
                      <p className="text-sm font-black text-zinc-300">{item.label}</p>
                      <p className="text-[10px] text-zinc-500 mt-1">{t("Tap to upload")}</p>
                    </div>
                  )}
                </label>
              ))}
            </div>
          </div>

          {/* Submit */}
          <div className="text-center">
            <button
              onClick={handleSubmit}
              disabled={!canSubmit || uploading}
              className="px-8 py-3.5 rounded-2xl text-sm font-black shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:scale-105 active:scale-95"
              style={{ background: canSubmit ? S.amber : '#D6D3D1', color: canSubmit ? S.dark : '#A8A29E' }}
            >
              {uploading ? '⏳ Submitting...' : '📸 Submit Weekly Check-Up'}
            </button>
            {!canSubmit && (
              <p className="text-[10px] text-zinc-500 mt-2 font-bold">
                {t("Add all 3 photos and your weight to continue (measurements are optional)")}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Body trends (weight & measurement charts) */}
      <BodyTrends entries={entries} />

      {/* Past Uploads Timeline */}
      {entries.length > 0 && (
        <div className="space-y-3">
          <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold text-center">{t("Your Check-Up History")} · {t("Tap a photo to view full screen")}</p>
          {[...entries].reverse().map((entry, i) => (
            <div key={i} className="bg-zinc-900 rounded-2xl border border-white/6 p-4 animate-slide-up" style={{ animationFillMode: 'both', animationDelay: `${i * 0.05}s` }}>
              <div className="flex items-center gap-2 mb-3">
                <span className="px-2 py-1 rounded-lg text-[10px] font-black" style={{ background: S.amberBg, color: S.amber }}>
                  {entry.type === 'initial' ? 'Initial Photos' : 'Weekly Check-Up'}
                </span>
                <span className="text-[10px] text-zinc-500 font-bold">{formatDate(entry.date)}</span>
                {entry.weight ? (
                  <span className="px-2 py-1 rounded-lg text-[10px] font-black bg-cyan-400/10 text-cyan-400 border border-cyan-400/20">
                    {entry.weight} kg
                  </span>
                ) : null}
                <button
                  onClick={() => setViewerIndex(i)}
                  className="ml-auto px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white transition"
                >
                  🔍 {t("View")}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {['front', 'side', 'back'].map(view => (
                  <div key={view}>
                    {entry.photos?.[view] ? (
                      <img
                        src={entry.photos[view]}
                        alt={view}
                        onClick={() => setViewerIndex(i)}
                        className="w-full h-32 object-cover rounded-xl border border-white/4 cursor-pointer hover:opacity-80 transition"
                      />
                    ) : (
                      <div className="w-full h-32 rounded-xl border-2 border-dashed border-white/6 flex items-center justify-center text-zinc-600 text-xs">—</div>
                    )}
                    <p className="text-[9px] text-zinc-500 uppercase tracking-widest text-center mt-1 font-bold">{view}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Fullscreen photo viewer / comparison */}
      {viewerIndex !== null && (
        <PhotoViewerModal
          entries={entries}
          index={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onNavigate={setViewerIndex}
        />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// GROCERY LIST MODAL — Printable PDF Grocery List
// ═══════════════════════════════════════════════════════════════
function GroceryListModal({ plan, onClose }) {
  const { t } = useTranslation();
  useEscape(onClose)
  const [prices, setPrices] = useState({})
  const [loadingPrices, setLoadingPrices] = useState(true)
  const [duration, setDuration] = useState(7)
  // Tick-off state, persisted per client & duration so a shopping trip survives refresh
  const [checkedItems, setCheckedItems] = useState({})
  const checkedStorageKey = `atf_grocery_${plan?.id || 'anon'}_${duration}`

  useEffect(() => {
    try {
      const raw = localStorage.getItem(checkedStorageKey)
      setCheckedItems(raw ? JSON.parse(raw) : {})
    } catch {
      setCheckedItems({})
    }
  }, [checkedStorageKey])

  function toggleItem(name) {
    setCheckedItems(prev => {
      const next = { ...prev, [name]: !prev[name] }
      try { localStorage.setItem(checkedStorageKey, JSON.stringify(next)) } catch { /* storage full */ }
      return next
    })
  }

  function shareOnWhatsApp() {
    const lines = groceryItems.map(item =>
      `${checkedItems[item.name] ? '☑' : '☐'} ${item.name} — ${item.roundedKg} kg`
    )
    const text =
      `🛒 ${t('Grocery list')} (${duration} ${t('days')})\n\n` +
      lines.join('\n') +
      `\n\n💰 ${t('Estimated Total')}: ${grandTotal.toFixed(0)} EGP`
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')
  }

  // Load grocery prices from Supabase
  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await supabase.from('system').select("data").eq('id', 'groceryPrices').maybeSingle()
        if (data?.data?.prices) setPrices(data.data.prices)
      } catch (e) {
        console.error('Error loading grocery prices:', e)
      }
      setLoadingPrices(false)
    }
    load()
  }, [])

  // Prevent body scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // ─── Rounding Logic ─────────────────────────────────────────
  // Round to nearest 0.5kg:
  // - 2.1 → 2.5, 2.3 → 2.5, 2.5 → 2.5
  // - 2.6 → 3.0, 2.8 → 3.0, 2.9 → 3.0
  function roundToHalfKg(kg) {
    const floored = Math.floor(kg)
    const frac = kg - floored
    if (frac === 0) return kg
    if (frac <= 0.5) return floored + 0.5
    return floored + 1
  }

  // ─── Aggregate Ingredients (Phase 3: Weekly-aware) ──────────────
  // Handle both legacy flat array and new weekly object
  function getAllMeals() {
    const raw = plan?.diet
    if (!raw) return []
    if (Array.isArray(raw)) return raw
    // Weekly object — aggregate all days
    const allMeals = []
    Object.values(raw).forEach(dayMeals => {
      if (Array.isArray(dayMeals)) allMeals.push(...dayMeals)
    })
    return allMeals
  }
  const meals = getAllMeals()
  const aggregated = {}
  const categoryMap = {} // track categories for grouping

  meals.forEach(meal => {
    (meal.items || []).forEach(item => {
      const name = (item.item || '').trim().toLowerCase()
      if (!name) return
      const grams = Number(item.grams) || 0
      if (aggregated[name]) {
        aggregated[name] += grams
      } else {
        aggregated[name] = grams
      }
      // Track category from ingredient data if available
      if (item.category && !categoryMap[name]) {
        categoryMap[name] = item.category
      }
    })
  })

  // Build sorted list with totals (daily × duration), rounded kg and prices
  const groceryItems = Object.entries(aggregated)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, dailyGrams]) => {
      const totalGrams = dailyGrams * duration
      const rawKg = totalGrams / 1000
      const roundedKg = roundToHalfKg(rawKg)
      const pricePerKg = prices[name] || 0
      const cost = roundedKg * pricePerKg
      return { name, dailyGrams, totalGrams, rawKg, roundedKg, pricePerKg, cost }
    })

  const grandTotal = groceryItems.reduce((acc, item) => acc + item.cost, 0)
  const unpricedCount = groceryItems.filter(item => item.pricePerKg === 0).length
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })

  function handlePrint() {
    window.print()
  }

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto animate-fade-in grocery-modal-backdrop"
      style={{ background: 'rgba(15,23,42,0.75)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="relative bg-zinc-900 rounded-2xl w-full max-w-2xl mt-8 mb-12 animate-modal-enter grocery-modal-content"
        style={{ boxShadow: '0 25px 60px rgba(0,0,0,0.3)' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header — hidden in print */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 border-b border-white/4 grocery-no-print">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{ background: 'linear-gradient(135deg, #D97706, #F59E0B)' }}
            >
              <span className="text-xl">🛒</span>
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-white leading-tight" style={{ fontFamily: "'Outfit',sans-serif" }}>
                {duration === 7 ? 'Weekly' : duration === 14 ? 'Bi-Weekly' : 'Monthly'} Grocery List
              </h3>
              <p className="text-xs text-zinc-500 font-bold">{today}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="bg-zinc-800 text-white text-xs sm:text-sm font-bold px-3 py-2 rounded-xl border border-white/10 hover:border-white/20 transition-colors grocery-no-print focus:outline-none focus:ring-2 focus:ring-amber-500/50 cursor-pointer"
              style={{ fontFamily: "'Outfit',sans-serif" }}
            >
              <option value={7}>{t("1 Week")}</option>
              <option value={14}>{t("2 Weeks")}</option>
              <option value={30}>{t("1 Month")}</option>
            </select>
            <button
              onClick={shareOnWhatsApp}
              className="px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all hover:scale-105 active:scale-95 grocery-no-print"
              style={{ background: '#25D366', color: 'white' }}
            >
              <span className="hidden sm:inline">💬 {t("Share")}</span>
              <span className="sm:hidden">💬</span>
            </button>
            <button
              onClick={handlePrint}
              className="px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all hover:scale-105 active:scale-95"
              style={{ background: S.green, color: 'white' }}
            >
              <span className="hidden sm:inline">{t("🖨️ Print / Download PDF")}</span>
              <span className="sm:hidden">{t("🖨️ Print")}</span>
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-white/5 hover:text-white transition"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Print Header — only visible in print */}
        <div className="grocery-print-header" style={{ display: 'none' }}>
          <div style={{ textAlign: 'center', marginBottom: '24px', paddingTop: '16px' }}>
            <h1 style={{ fontSize: '28px', fontWeight: 900, margin: '0 0 4px 0', fontFamily: "'Outfit',sans-serif" }}>
              🛒 {duration === 7 ? 'Weekly' : duration === 14 ? 'Bi-Weekly' : 'Monthly'} Grocery List
            </h1>
            <p style={{ fontSize: '13px', color: '#78716C', margin: 0 }}>
              AT Fitness — Generated on {today}
            </p>
          </div>
        </div>

        {/* Content */}
        <div className="px-6 py-5">
          {loadingPrices ? (
            <div className="text-center py-16 text-zinc-500">
              <p className="text-4xl mb-4 animate-pulse-soft">🛒</p>
              <p className="font-bold">{t("Loading grocery list...")}</p>
            </div>
          ) : groceryItems.length === 0 ? (
            <div className="text-center py-16 text-zinc-500">
              <p className="text-4xl mb-3">🍽️</p>
              <p className="font-bold">{t("No food items in your diet plan")}</p>
              <p className="text-sm">{t("Ask your coach to add meals to generate a grocery list.")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto overflow-y-auto max-h-[55vh] pb-4">
              {/* Tick-off progress */}
              {groceryItems.length > 0 && (
                <div className="flex items-center justify-between px-2 pb-3 grocery-no-print">
                  <div className="flex items-center gap-2">
                    <div className="w-32 h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${Math.round((groceryItems.filter(i => checkedItems[i.name]).length / groceryItems.length) * 100)}%` }}
                      />
                    </div>
                    <span className="text-xs font-bold text-zinc-400">
                      ✓ {groceryItems.filter(i => checkedItems[i.name]).length}/{groceryItems.length} {t("in cart")}
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setCheckedItems({})
                      try { localStorage.removeItem(checkedStorageKey) } catch { /* ignore */ }
                    }}
                    className="text-[10px] font-bold text-zinc-500 hover:text-white transition uppercase tracking-widest"
                  >
                    {t("Reset")}
                  </button>
                </div>
              )}
              {/* Table */}
              <table className="w-full grocery-table min-w-[500px]" style={{ borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid rgba(255,255,255,0.1)' }}>
                    <th className="text-center py-3 px-2 text-xs font-black text-zinc-500 uppercase tracking-widest grocery-no-print" style={{ fontFamily: "'Outfit',sans-serif", width: 36 }}>
                      ✓
                    </th>
                    <th className="text-left py-3 px-2 text-xs font-black text-zinc-500 uppercase tracking-widest" style={{ fontFamily: "'Outfit',sans-serif" }}>
                      {t("Ingredient")}
                    </th>
                    <th className="text-center py-3 px-2 text-xs font-black text-zinc-500 uppercase tracking-widest" style={{ fontFamily: "'Outfit',sans-serif" }}>
                      Qty/{duration === 7 ? 'Wk' : duration === 14 ? '2Wk' : 'Mo'} (kg)
                    </th>
                    <th className="text-center py-3 px-2 text-xs font-black text-zinc-500 uppercase tracking-widest" style={{ fontFamily: "'Outfit',sans-serif" }}>
                      {t("Price/kg")}
                    </th>
                    <th className="text-right py-3 px-2 text-xs font-black text-zinc-500 uppercase tracking-widest" style={{ fontFamily: "'Outfit',sans-serif" }}>
                      {t("Cost")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groceryItems.map((item, i) => {
                    const isChecked = !!checkedItems[item.name]
                    return (
                    <tr
                      key={item.name}
                      onClick={() => toggleItem(item.name)}
                      className="cursor-pointer"
                      style={{
                        borderBottom: '1px solid rgba(255,255,255,0.05)',
                        background: isChecked
                          ? 'rgba(16,185,129,0.06)'
                          : i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.05)',
                        opacity: isChecked ? 0.6 : 1,
                      }}
                    >
                      <td className="py-3 px-2 text-center grocery-no-print">
                        <span
                          className="inline-flex items-center justify-center w-5 h-5 rounded-md border transition"
                          style={{
                            background: isChecked ? '#10B981' : 'transparent',
                            borderColor: isChecked ? '#10B981' : 'rgba(255,255,255,0.2)',
                            color: 'white',
                            fontSize: 11,
                          }}
                        >
                          {isChecked ? '✓' : ''}
                        </span>
                      </td>
                      <td className="py-3 px-2">
                        <span className={`text-sm font-bold capitalize ${isChecked ? 'line-through text-zinc-500' : 'text-zinc-100'}`} style={{ fontFamily: "'Outfit',sans-serif" }}>
                          {item.name}
                        </span>
                        <span className="text-xs text-zinc-500 ml-2">
                          ({item.dailyGrams}g/day × {duration})
                        </span>
                      </td>
                      <td className="py-3 px-2 text-center">
                        <span
                          className="inline-block px-3 py-1 rounded-lg text-sm font-black"
                          style={{ background: '#FFFBEB', color: '#D97706', border: '1px solid #FDE68A' }}
                        >
                          {item.roundedKg} kg
                        </span>
                      </td>
                      <td className="py-3 px-2 text-center text-sm font-semibold" style={{ fontFamily: "'Outfit',sans-serif", color: item.pricePerKg > 0 ? '#78716C' : '#DC2626' }}>
                        {item.pricePerKg > 0 ? `${item.pricePerKg} EGP` : 'Unknown'}
                      </td>
                      <td className="py-3 px-2 text-right text-sm font-black" style={{ fontFamily: "'Outfit',sans-serif", color: item.pricePerKg > 0 ? '#F59E0B' : '#DC2626' }}>
                        {item.pricePerKg > 0 ? `${item.cost.toFixed(0)} EGP` : 'Not calculated'}
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>

              {/* Grand Total */}
              <div
                className="mt-4 flex items-center justify-between px-4 py-4 rounded-2xl"
                style={{ background: S.dark }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-lg">💰</span>
                  <div>
                    <span className="text-sm font-black text-white" style={{ fontFamily: "'Outfit',sans-serif" }}>
                      {t("Estimated Total")}
                    </span>
                    {unpricedCount > 0 && (
                      <p className="text-[10px] text-red-400 font-bold mt-0.5">
                        ⚠ {unpricedCount} item{unpricedCount !== 1 ? 's' : ''} not calculated (price unknown)
                      </p>
                    )}
                  </div>
                </div>
                <span
                  className="text-2xl font-black"
                  style={{ color: '#F59E0B', fontFamily: "'Outfit',sans-serif" }}
                >
                  {grandTotal.toFixed(0)} EGP
                </span>
              </div>

              {/* Notes */}
              <div className="mt-4 px-3 py-2.5 rounded-xl bg-white/3 border border-white/6">
                <p className="text-xs text-zinc-500" style={{ fontFamily: "'Outfit',sans-serif" }}>
                  <span className="font-bold text-zinc-400">{t("📝 Note:")}</span> Quantities are rounded to the nearest 0.5 kg for practical shopping. Prices are estimates based on current market rates.
                  {unpricedCount > 0 && ' Some items have unknown prices — contact your coach to update.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Print Footer — only visible in print */}
        <div className="grocery-print-footer" style={{ display: 'none' }}>
          <div style={{ textAlign: 'center', padding: '16px 0', borderTop: '1px solid #E7E5E4', marginTop: '16px' }}>
            <p style={{ fontSize: '11px', color: '#A8A29E', margin: 0 }}>
              AT Fitness Coaching · Grocery List · {today}
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════
// EDUCATE VIEW — Client-Facing Educational Resources
// ═══════════════════════════════════════════════════════════════
function EducateView({ isProMember = false }) {
  const { t } = useTranslation();
  const [resources, setResources] = useState([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from('system').select("data").eq('id', 'educate').maybeSingle()
      if (data?.data?.resources) setResources(data.data.resources)
      setLoading(false)
    }
    load()

    const sub = supabase.channel('educate_client').on('postgres_changes', { event: '*', schema: 'public', table: 'system', filter: 'id=eq.educate' }, payload => {
      if (payload.new?.data?.resources) setResources(payload.new.data.resources)
    }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [])

  function getEmbedUrl(url) {
    if (!url || typeof url !== 'string') return null
    const ytMatch = url.match(/(?:(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=))|(?:youtu\.be\/))([^"&?\/\s]{11})/i)
    if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}?rel=0&modestbranding=1`
    const vimeo = url.match(/(?:vimeo\.com\/|player\.vimeo\.com\/video\/)(\d+)/i)
    if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`
    if (url.includes('youtube.com/embed') || url.includes('player.vimeo.com')) return url
    return null
  }

  const formatDate = (iso) => {
    if (!iso) return ''
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  if (loading) {
    return (
      <div className="text-center py-20 text-zinc-500">
        <p className="text-4xl mb-4 animate-pulse-soft">📖</p>
        <p className="font-bold">{t("Loading resources...")}</p>
      </div>
    )
  }

  if (resources.length === 0) {
    return (
      <div className="text-center py-20 text-zinc-500">
        <p className="text-4xl mb-3">📖</p>
        <p className="font-bold">{t("No resources yet")}</p>
        <p className="text-sm">{t("Your coach hasn't shared any educational content yet.")}</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="text-center mb-2">
        <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold">{t("📖 Learn & Grow")}</p>
      </div>

      {resources.map((res, i) => {
        const isExpanded = expandedId === res.id
        const embedUrl = res.type === 'video' ? getEmbedUrl(res.url) : null
        const isProResource = (res.accessLevel || 'free') === 'pro'
        const isLocked = isProResource && !isProMember

        return (
          <div
            key={res.id}
            className={`rounded-2xl border overflow-hidden animate-slide-up relative ${isLocked ? 'bg-red-950/40 border-red-500/30' : 'bg-zinc-900 border-white/6'}`}
            style={{ animationFillMode: 'both', animationDelay: `${i * 0.06}s` }}
          >
            {/* Header — always visible, click to expand */}
            <button
              onClick={() => !isLocked && setExpandedId(isExpanded ? null : res.id)}
              className={`w-full px-5 py-4 flex items-center gap-3 text-left transition ${isLocked ? 'cursor-not-allowed bg-red-500/5' : 'hover:bg-white/3'}`}
            >
              <div
                className="w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center text-lg"
                style={{
                  background: res.type === 'paragraph' ? '#FFFBEB' : res.type === 'pdf' ? '#FEF2F2' : '#EFF6FF',
                  border: `1px solid ${res.type === 'paragraph' ? '#FDE68A' : res.type === 'pdf' ? '#FECACA' : '#BFDBFE'}`,
                }}
              >
                {res.type === 'paragraph' ? '📝' : res.type === 'pdf' ? '📄' : '🎬'}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-black text-white text-sm" style={{ fontFamily: "'Outfit',sans-serif" }}>
                  {res.title}
                </h4>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {res.type === 'paragraph' ? 'Article' : res.type === 'pdf' ? 'PDF Document' : 'Video'} · {formatDate(res.date)}
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border ${isProResource ? 'text-amber-300 border-amber-400/30 bg-amber-500/10' : 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10'}`}>
                  {isProResource ? t('Pro') : t('Free')}
                </span>
                {isProResource && (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border text-red-300 border-red-400/30 bg-red-500/10">
                    {isLocked ? t('Locked') : t('Unlocked')}
                  </span>
                )}
              </div>
              <span className={`text-zinc-500 text-sm transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
                ▼
              </span>
            </button>

            {isLocked && (
              <div className="mx-5 mb-5 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 backdrop-blur-md">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-400/30 flex items-center justify-center text-xl">
                    🔒
                  </div>
                  <div>
                    <p className="text-sm font-black text-red-200">{t("Pro members only")}</p>
                    <p className="text-xs text-red-300/80 mt-1">
                      {t("This resource is unlocked only for subscribed Pro members. Contact your coach to upgrade.")}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Expanded content */}
            {isExpanded && !isLocked && (
              <div className="px-5 pb-5 border-t border-white/4 pt-4 animate-fade-in">
                {res.type === 'paragraph' && res.content && (
                  <div
                    className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap"
                    style={{ fontFamily: "'Outfit',sans-serif" }}
                  >
                    {res.content}
                  </div>
                )}

                {res.type === 'pdf' && res.fileData && (
                  <div className="flex flex-col gap-3">
                    <div className="bg-white/5 border border-white/6 rounded-xl p-6 text-center">
                      <p className="text-4xl mb-3">📄</p>
                      <p className="text-sm font-bold text-white mb-1">{res.fileName || 'Document.pdf'}</p>
                      <p className="text-xs text-zinc-500">{t("PDF Document")}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={res.fileData}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex justify-center items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all hover:scale-105"
                        style={{ background: S.amber, color: S.dark }}
                      >
                        {t("👁 View in New Tab")}
                      </a>
                      <a
                        href={res.fileData}
                        download={res.fileName || 'document.pdf'}
                        className="flex-1 inline-flex justify-center items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all hover:scale-105"
                        style={{ background: S.dark, color: 'white' }}
                      >
                        {t("⬇ Download")}
                      </a>
                    </div>
                  </div>
                )}

                {res.type === 'video' && embedUrl && (
                  <div className="rounded-xl overflow-hidden border border-white/6 aspect-video">
                    <iframe
                      src={embedUrl}
                      className="w-full h-full"
                      allowFullScreen
                      title={res.title}
                    />
                  </div>
                )}

                {res.type === 'video' && !embedUrl && res.url && (
                  <a
                    href={res.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all hover:scale-105"
                    style={{ background: S.dark, color: 'white' }}
                  >
                    {t("🎬 Watch Video →")}
                  </a>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PROFILE MODAL — Avatar, Subscription Dates, Photo Upload
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// WEEKLY PROGRESS REPORT — "Your week in review" card + full modal
// ═══════════════════════════════════════════════════════════════
export function getLatestWeekEnd() {
  // The most recent *completed* Friday (window is Sat 00:00 → Fri 23:59)
  const d = new Date()
  const daysSinceFriday = ((d.getDay() + 2) % 7) || 7
  d.setDate(d.getDate() - daysSinceFriday)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function findExerciseName(nodes, exId) {
  if (!Array.isArray(nodes) || !exId) return null
  for (const node of nodes) {
    if (!node) continue
    if (node.id === exId && node.name) return node.name
    const inExercises = findExerciseName(node.exercises, exId)
    if (inExercises) return inExercises
    const inDays = findExerciseName(node.days, exId)
    if (inDays) return inDays
  }
  return null
}

function WeeklyReportCard({ user, plan }) {
  const { t } = useTranslation()
  const [weekEnd] = useState(getLatestWeekEnd)
  const [report, setReport] = useState(null)
  const [coachNote, setCoachNote] = useState(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    let mounted = true
    ;(async () => {
      try {
        const [reportRes, noteRes] = await Promise.all([
          supabase.rpc('build_weekly_report', { p_client_id: user.id, p_week_end: weekEnd }),
          supabase.from('weekly_reports').select('coach_note').eq('client_id', user.id).eq('week_end', weekEnd).maybeSingle(),
        ])
        if (!mounted) return
        if (!reportRes.error && reportRes.data) setReport(reportRes.data)
        if (noteRes.data?.coach_note) setCoachNote(noteRes.data.coach_note)
      } catch (err) {
        console.error('Failed to load weekly report:', err)
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [user?.id, weekEnd])

  if (loading || !report) return null

  const workouts = report.workouts || {}
  const checkins = report.checkins || {}
  const body = report.body || {}
  const weightChange = body.weight_change != null ? Number(body.weight_change) : null

  return (
    <>
      <div id="weekly-report" className="bg-zinc-900 rounded-2xl border border-amber-500/20 p-5 animate-fade-in">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="font-black text-white">📊 {t('Your Week in Review')}</h3>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">
              {formatDate(`${report.week_start}T12:00:00`)} — {formatDate(`${report.week_end}T12:00:00`)}
            </p>
          </div>
          <button
            onClick={() => setOpen(true)}
            className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 text-xs font-black transition active:scale-95 border border-amber-500/25"
          >
            {t('View report')} →
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="bg-white/3 border border-white/6 rounded-xl p-3 text-center">
            <p className="text-lg font-black text-emerald-400">{workouts.done || 0}<span className="text-zinc-500 text-sm">/{workouts.goal || 3}</span></p>
            <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest">{t('Workouts')}</p>
          </div>
          <div className="bg-white/3 border border-white/6 rounded-xl p-3 text-center">
            <p className="text-lg font-black text-amber-400">{checkins.submitted || 0}<span className="text-zinc-500 text-sm">/7</span></p>
            <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest">{t('Check-ins')}</p>
          </div>
          <div className="bg-white/3 border border-white/6 rounded-xl p-3 text-center">
            <p className={`text-lg font-black ${weightChange == null ? 'text-zinc-500' : weightChange <= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
              {weightChange == null ? '—' : `${weightChange > 0 ? '+' : ''}${Number(weightChange.toFixed(1))}`}
            </p>
            <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest">{t('Weight (kg)')}</p>
          </div>
        </div>

        {coachNote && (
          <div className="mt-3 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
            <p className="text-[9px] text-amber-500 font-black uppercase tracking-widest mb-0.5">✍️ {t("Coach's note")}</p>
            <p className="text-xs text-zinc-200 leading-relaxed">{coachNote}</p>
          </div>
        )}
      </div>

      {open && (
        <WeeklyReportModal
          report={report}
          coachNote={coachNote}
          plan={plan}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function WeeklyReportModal({ report, coachNote, plan, onClose }) {
  const { t } = useTranslation()
  useEscape(onClose)

  const workouts = report.workouts || {}
  const checkins = report.checkins || {}
  const body = report.body || {}
  const steps = report.steps || {}
  const measurements = body.measurements || {}
  const weightChange = body.weight_change != null ? Number(body.weight_change) : null
  const bestLift = workouts.best_lift
  const bestLiftName = bestLift ? (findExerciseName(plan?.training, bestLift.exercise_id) || t('Best lift')) : null
  const photos = body.photos || {}
  const ratingLabels = { great: t('Great'), okay: t('Okay'), difficult: t('Difficult') }
  const nutritionLabels = { fully_on_plan: t('Fully on plan'), mostly_on_plan: t('Mostly on plan'), off_plan: t('Off plan') }

  return createPortal(
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-zinc-900 border border-white/10 rounded-2xl overflow-hidden max-h-[88vh] flex flex-col animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/6 flex-shrink-0">
          <div>
            <h3 className="font-black text-white">📊 {t('Your Week in Review')}</h3>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">
              {formatDate(`${report.week_start}T12:00:00`)} — {formatDate(`${report.week_end}T12:00:00`)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {/* Training */}
          <div className="bg-white/3 border border-white/6 rounded-xl p-4 space-y-2.5">
            <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest">💪 {t('Training')}</p>
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs text-zinc-400 font-bold mb-1">
                  <span>{t('Workouts')}</span>
                  <span className="text-white">{workouts.done || 0} / {workouts.goal || 3}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, ((workouts.done || 0) / Math.max(1, workouts.goal || 3)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 border border-white/10">
                ⏱ {Math.round((workouts.minutes || 0) / 60 * 10) / 10}h {t('trained')}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 border border-white/10">
                🏋️ {Math.round(workouts.volume || 0).toLocaleString()} kg {t('volume')}
              </span>
              {bestLift && (
                <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-amber-500/15 text-amber-400 border border-amber-500/25">
                  🏆 {t('Best lift')}: {bestLiftName} {bestLift.weight}{bestLift.unit || 'kg'} × {bestLift.reps}
                </span>
              )}
            </div>
          </div>

          {/* Consistency */}
          <div className="bg-white/3 border border-white/6 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest">✅ {t('Consistency')}</p>
              {checkins.streak > 0 && (
                <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-amber-500/15 text-amber-400 border border-amber-500/25">
                  🔥 {checkins.streak} {t('day streak')}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-zinc-400 font-bold">
              <span>{t('Check-ins submitted')}</span>
              <span className="text-white">{checkins.submitted || 0} / 7</span>
            </div>
            {checkins.day_ratings && Object.keys(checkins.day_ratings).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(checkins.day_ratings).map(([key, count]) => (
                  <span key={key} className="px-2 py-1 rounded-lg text-[10px] font-bold bg-white/5 text-zinc-300 border border-white/10">
                    {ratingLabels[key] || key}: {count}
                  </span>
                ))}
              </div>
            )}
            {checkins.nutrition && Object.keys(checkins.nutrition).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(checkins.nutrition).map(([key, count]) => (
                  <span key={key} className="px-2 py-1 rounded-lg text-[10px] font-bold bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                    🥗 {nutritionLabels[key] || key}: {count}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Body */}
          <div className="bg-white/3 border border-white/6 rounded-xl p-4 space-y-2.5">
            <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest">📈 {t('Body')}</p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-zinc-400 font-bold">{t('Weight')}:</span>
              <span className="text-xs text-zinc-400">{body.weight_first != null ? `${body.weight_first} kg` : '—'}</span>
              <span className="text-zinc-600">→</span>
              <span className="text-xs text-white font-black">{body.weight_last != null ? `${body.weight_last} kg` : '—'}</span>
              {weightChange != null && (
                <span className={`text-xs font-black ${weightChange <= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  ({weightChange > 0 ? '+' : ''}{Number(weightChange.toFixed(1))} kg)
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(measurements).map(([key, m]) => {
                if (!m || m.start == null || m.end == null) return null
                const delta = Number(m.end) - Number(m.start)
                return (
                  <div key={key} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/3 border border-white/5">
                    <span className="text-[10px] text-zinc-500 font-bold uppercase">{t(key.charAt(0).toUpperCase() + key.slice(1))}</span>
                    <span className={`text-[10px] font-black ${delta <= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {delta > 0 ? '+' : ''}{Number(delta.toFixed(1))} cm
                    </span>
                  </div>
                )
              })}
            </div>
            {(photos.current?.photos?.front || photos.previous?.photos?.front) && (
              <div>
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1.5">{t('Photo compare')}</p>
                <div className="grid grid-cols-2 gap-2">
                  {photos.previous?.photos?.front && (
                    <div>
                      <img src={photos.previous.photos.front} alt="" className="w-full h-36 object-cover rounded-xl border border-white/6" />
                      <p className="text-[9px] text-zinc-500 text-center mt-1 font-bold">{t('Previous')}</p>
                    </div>
                  )}
                  {photos.current?.photos?.front && (
                    <div>
                      <img src={photos.current.photos.front} alt="" className="w-full h-36 object-cover rounded-xl border border-amber-500/30" />
                      <p className="text-[9px] text-amber-400 text-center mt-1 font-bold">{t('Latest')}</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Steps */}
          <div className="bg-white/3 border border-white/6 rounded-xl p-4 space-y-1.5">
            <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest">👟 {t('Steps')}</p>
            <div className="flex flex-wrap gap-2">
              <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 border border-white/10">
                {t('Daily average')}: {Number(steps.avg || 0).toLocaleString()}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 border border-white/10">
                {t('Best day')}: {Number(steps.best || 0).toLocaleString()}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 border border-white/10">
                {t('Goal')}: {Number(steps.goal || 8000).toLocaleString()}
              </span>
            </div>
          </div>

          {coachNote && (
            <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
              <p className="text-[9px] text-amber-500 font-black uppercase tracking-widest mb-1">✍️ {t("Coach's note")}</p>
              <p className="text-sm text-zinc-200 leading-relaxed">{coachNote}</p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════
// RENEW / UPGRADE SHEET — manual payment approval flow
// ═══════════════════════════════════════════════════════════════
function RenewSheet({ user, onClose }) {
  const { t } = useTranslation()
  const { toast } = useToast()
  useEscape(onClose)
  const [settings, setSettings] = useState(null)
  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedTier, setSelectedTier] = useState(null)
  const [proofFile, setProofFile] = useState(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const fileRef = useRef(null)

  const loadPayments = async () => {
    const { data } = await supabase
      .from('payments')
      .select('*')
      .eq('client_id', user.id)
      .order('created_at', { ascending: false })
      .limit(10)
    setPayments(data || [])
  }

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const settingsRes = await supabase.from('system').select('data').eq('id', 'payment_settings').maybeSingle()
        if (mounted) setSettings(settingsRes.data?.data?.payment || null)
        await loadPayments()
      } catch (err) {
        console.error('Failed to load payment settings:', err)
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id])

  const pending = payments.find(p => p.status === 'pending')
  const tiers = settings?.tiers || []

  async function submitPayment() {
    if (!selectedTier || submitting) return
    setSubmitting(true)
    try {
      let proofUrl = null
      if (proofFile) {
        const ext = proofFile.name.split('.').pop() || 'jpg'
        // Named like check-in photos so account cleanup covers it
        const path = `${user.id}_payment_${Date.now()}.${ext}`
        const { error: upErr } = await supabase.storage.from('checkin-photos').upload(path, proofFile)
        if (upErr) throw upErr
        proofUrl = supabase.storage.from('checkin-photos').getPublicUrl(path).data.publicUrl
      }

      const { error } = await supabase.from('payments').insert({
        client_id: user.id,
        tier: selectedTier.id,
        months: selectedTier.months,
        amount_egp: selectedTier.price > 0 ? selectedTier.price : null,
        proof_url: proofUrl,
        note: note.trim() || null,
      })
      if (error) throw error

      toast(t('Payment submitted! Your coach will activate it shortly.'), 'success')
      setProofFile(null)
      setNote('')
      setSelectedTier(null)
      await loadPayments()
    } catch (err) {
      console.error('Failed to submit payment:', err)
      toast(t('Could not submit payment. Please try again.'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const statusChip = (status) => {
    if (status === 'approved') return <span className="px-2 py-0.5 rounded-lg text-[9px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">{t('Approved')}</span>
    if (status === 'rejected') return <span className="px-2 py-0.5 rounded-lg text-[9px] font-black bg-red-500/15 text-red-400 border border-red-500/25">{t('Rejected')}</span>
    return <span className="px-2 py-0.5 rounded-lg text-[9px] font-black bg-amber-500/15 text-amber-400 border border-amber-500/25">{t('Pending')}</span>
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-zinc-900 border border-white/10 rounded-2xl overflow-hidden max-h-[88vh] flex flex-col animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/6 flex-shrink-0">
          <h3 className="font-black text-white">💳 {t('Renew / Upgrade')}</h3>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {loading ? (
            <LoadingView label={t('Loading payment options…')} rows={2} />
          ) : (
            <>
              {pending ? (
                <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
                  <p className="text-sm font-black text-amber-400">⏳ {t('Payment awaiting approval')}</p>
                  <p className="text-xs text-zinc-400 mt-1">
                    {t('Your coach will review it and activate your subscription shortly.')}
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-zinc-400">{t('Choose a plan, transfer using the details below, then upload your payment screenshot.')}</p>

                  <div className="grid grid-cols-2 gap-2">
                    {tiers.map(tier => (
                      <button
                        key={tier.id}
                        onClick={() => setSelectedTier(tier)}
                        className={`p-3 rounded-xl border text-left transition ${
                          selectedTier?.id === tier.id
                            ? 'bg-amber-500/15 border-amber-500/40'
                            : 'bg-white/3 border-white/6 hover:border-white/15'
                        }`}
                      >
                        <p className="text-white font-black text-sm">{tier.label || tier.id}</p>
                        <p className={`text-xs font-black mt-0.5 ${selectedTier?.id === tier.id ? 'text-amber-400' : 'text-zinc-400'}`}>
                          {tier.price > 0 ? `${tier.price} ${settings?.currency || 'EGP'}` : t('Contact coach')}
                        </p>
                      </button>
                    ))}
                  </div>

                  {settings?.instructions && (
                    <div className="px-4 py-3 rounded-xl bg-white/3 border border-white/6">
                      <p className="text-[9px] text-zinc-500 font-black uppercase tracking-widest mb-1.5">{t('Payment details')}</p>
                      {settings.instructions.split('\n').map((line, i) => (
                        <p key={i} className="text-xs text-zinc-200 font-semibold leading-relaxed">{line}</p>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <button
                      onClick={() => fileRef.current?.click()}
                      className="w-full px-4 py-3 rounded-xl border-2 border-dashed border-white/15 hover:border-amber-500/40 text-zinc-400 hover:text-amber-400 text-xs font-bold transition"
                    >
                      {proofFile ? `📎 ${proofFile.name}` : `📤 ${t('Upload payment screenshot')}`}
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => setProofFile(e.target.files?.[0] || null)}
                    />
                    <input
                      value={note}
                      onChange={e => setNote(e.target.value)}
                      placeholder={t('Reference number or note (optional)')}
                      className="w-full px-4 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <button
                    onClick={submitPayment}
                    disabled={!selectedTier || submitting}
                    className={`w-full py-3 rounded-xl text-sm font-black transition ${
                      !selectedTier || submitting
                        ? 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
                        : 'bg-amber-500 text-zinc-900 hover:bg-amber-400 active:scale-95'
                    }`}
                  >
                    {submitting ? t('Submitting…') : t('I paid — submit for approval')}
                  </button>
                </>
              )}

              {payments.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[9px] text-zinc-500 font-black uppercase tracking-widest">{t('Payment history')}</p>
                  {payments.map(p => (
                    <div key={p.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/3 border border-white/6">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-white font-bold">{p.tier} · {p.months} {t('month(s)')}</p>
                        <p className="text-[10px] text-zinc-500 font-bold">
                          {new Date(p.created_at).toLocaleDateString()}
                          {p.amount_egp ? ` · ${p.amount_egp} EGP` : ''}
                        </p>
                      </div>
                      {statusChip(p.status)}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

function ProfileModal({ user, onClose, onUpdate, onRenew }) {
  const { lang, changeLanguage, t } = useTranslation();
  useEscape(onClose)
  const [uploading, setUploading] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(user?.avatar_url || null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [selectedLang, setSelectedLang] = useState(lang)
  const [saving, setSaving] = useState(false)
  const [showPasswordChange, setShowPasswordChange] = useState(false)
  const [passwords, setPasswords] = useState({ old: '', new: '', confirm: '' })
  const [passErr, setPassErr] = useState('')
  const [passSuccess, setPassSuccess] = useState(false)
  const [updatingPass, setUpdatingPass] = useState(false)
  const [profile, setProfile] = useState({
    name: user?.name || '',
    goal: user?.goal || '',
    whatsapp: user?.whatsapp || '',
  })
  const [profileErr, setProfileErr] = useState('')
  const fileRef = useRef(null)

  const initials = getInitials(user?.name)
  const membership = getMembership(user)

  function handleFileSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setSelectedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  async function handleSave() {
    setSaving(true)
    setProfileErr('')
    let finalUrl = previewUrl;

    try {
      if (!profile.name.trim()) {
        throw new Error('NAME_REQUIRED')
      }

      const updates = {
        name: profile.name.trim(),
        goal: profile.goal.trim(),
        whatsapp: profile.whatsapp.trim(),
      }

      if (selectedFile) {
        const fileExt = selectedFile.name.split(".").pop()
        const filePath = `avatars/${user.id}.${fileExt}`

        const { error: upErr } = await supabase.storage.from('checkin-photos').upload(filePath, selectedFile, { upsert: true })
        if (upErr) throw upErr

        const { data: urlData } = supabase.storage.from('checkin-photos').getPublicUrl(filePath)
        finalUrl = urlData.publicUrl + '?t=' + Date.now() // cache bust
        updates.avatar_url = finalUrl
      }

      const { error: dbErr } = await supabase.from('users').update(updates).eq('id', user.id)
      if (dbErr) throw dbErr

      changeLanguage(selectedLang);
      onUpdate(updates);
      onClose();
    } catch (err) {
      console.error('Error saving profile:', err)
      if (err?.message === 'NAME_REQUIRED') {
        setProfileErr(t('Name cannot be empty.'))
      } else if (!navigator.onLine) {
        setProfileErr(t('You appear to be offline. Changes were not saved.'))
      } else {
        setProfileErr(t('Failed to save settings. Please try again.'))
      }
    }
    setSaving(false)
  }

  async function handlePasswordUpdate() {
    if (!passwords.old || !passwords.new || !passwords.confirm) {
      setPassErr("All fields are required")
      return
    }
    if (passwords.new !== passwords.confirm) {
      setPassErr("New passwords do not match")
      return
    }
    if (passwords.new.length < 6) {
      setPassErr("Password must be at least 6 characters")
      return
    }

    setUpdatingPass(true)
    setPassErr('')
    setPassSuccess(false)

    try {
      // 1. Verify old password by re-authenticating
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: passwords.old,
      })
      if (authErr) throw new Error("Incorrect current password")

      // 2. Update to new password
      const { error: updateErr } = await supabase.auth.updateUser({ password: passwords.new })
      if (updateErr) throw updateErr

      setPassSuccess(true)
      setPasswords({ old: '', new: '', confirm: '' })
      setTimeout(() => setShowPasswordChange(false), 2000)
    } catch (err) {
      setPassErr(err.message || "Failed to update password")
    } finally {
      setUpdatingPass(false)
    }
  }

  const formatDate = (iso) => {
    if (!iso) return '—'
    return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
  }

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(12px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-zinc-900 rounded-3xl border border-white/6 overflow-hidden animate-slide-up"
        style={{ animationDuration: '0.25s' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative px-6 pt-8 pb-4 text-center">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/5 transition text-sm"
          >✕</button>

          <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest mb-5">{t("My Profile")}</p>

          {/* Avatar */}
          <div className="relative mx-auto w-24 h-24 mb-4">
            <div
              className="w-24 h-24 rounded-full flex items-center justify-center overflow-hidden border-2 border-amber-400/30"
              style={{ background: previewUrl ? 'transparent' : S.dark, color: S.amber, fontSize: 32, fontWeight: 900 }}
            >
              {previewUrl ? (
                <img src={previewUrl} alt="Avatar" className="w-full h-full object-cover" />
              ) : initials}
            </div>
            <button
              onClick={() => fileRef.current?.click()}
              className="absolute bottom-0 right-0 w-8 h-8 rounded-full flex items-center justify-center text-sm transition hover:scale-110"
              style={{ background: S.amber, color: S.dark }}
            >📷</button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileSelect}
            />
          </div>

          <h3 className="text-lg font-black text-white">{user?.name || 'Client'}</h3>
          <p className="text-xs text-zinc-500 mt-0.5">{user?.email}</p>
        </div>
        
        {/* Profile Details */}
        <div className="px-6 pb-2 space-y-2">
          <label className="block text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
            {t("My Details")}
          </label>
          <div>
            <label className="block text-[10px] font-bold text-zinc-500 mb-1">{t("Name")}</label>
            <input
              value={profile.name}
              onChange={e => setProfile(p => ({ ...p, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              placeholder={t("Your name")}
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-zinc-500 mb-1">{t("Goal")}</label>
            <input
              value={profile.goal}
              onChange={e => setProfile(p => ({ ...p, goal: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              placeholder={t("e.g. Lose fat, build muscle")}
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-zinc-500 mb-1">{t("WhatsApp")}</label>
            <input
              value={profile.whatsapp}
              onChange={e => setProfile(p => ({ ...p, whatsapp: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              placeholder="+201XXXXXXXXX"
            />
          </div>
        </div>

        {/* Language Selection */}
        <div className="px-6 pb-2">
          <label className="block text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-2 text-center">
            {t("Language")}
          </label>
          <div className="flex bg-black/40 p-1 rounded-xl w-3/4 mx-auto border border-white/5">
            <button 
              onClick={() => setSelectedLang('en')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${selectedLang === 'en' ? 'bg-amber-500 text-slate-900 shadow-md' : 'text-zinc-500 hover:text-white'}`}
            >
              {t("English")}
            </button>
            <button 
              onClick={() => setSelectedLang('ar')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${selectedLang === 'ar' ? 'bg-amber-500 text-slate-900 shadow-md' : 'text-zinc-500 hover:text-white'}`}
            >
              {t("Arabic")}
            </button>
          </div>
        </div>

        {/* Subscription Info */}
        <div className="px-6 pb-6 space-y-3">
          <div className="bg-white/3 border border-white/6 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-500">{t("Status")}</span>
              <span className={`text-xs font-black px-2 py-0.5 rounded-lg ${
                membership.status === 'active' ? 'bg-emerald-500/15 text-emerald-400'
                  : membership.status === 'expiring' ? 'bg-amber-500/15 text-amber-400'
                  : membership.status === 'expired' ? 'bg-red-500/15 text-red-400'
                  : 'bg-white/5 text-zinc-400'
              }`}>
                {membership.status === 'active' && `${t("Pro")} · ${membership.daysLeft} ${t("days left")}`}
                {membership.status === 'expiring' && `${t("Pro")} · ${membership.daysLeft} ${t("days left")}`}
                {membership.status === 'expired' && t("Expired")}
                {membership.status === 'none' && (membership.isPro ? t("Pro Member") : t("Free plan"))}
              </span>
            </div>
            <div className="h-px bg-white/5" />
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-500">{t("Subscription Start")}</span>
              <span className="text-xs font-bold text-emerald-400">{formatDate(getSubscriptionDates(user).start)}</span>
            </div>
            <div className="h-px bg-white/5" />
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-500">{t("Subscription End")}</span>
              <span className={`text-xs font-bold ${membership.status === 'expired' ? 'text-red-400' : 'text-amber-400'}`}>{formatDate(getSubscriptionDates(user).end)}</span>
            </div>
            {(membership.status === 'expired' || membership.status === 'expiring') && (
              <>
                <div className="h-px bg-white/5" />
                <p className="text-[10px] text-zinc-400 leading-relaxed">
                  ⏳ {membership.status === 'expired'
                    ? t('Your subscription has expired. Contact your coach to renew and regain access.')
                    : t('Renew soon to keep your access without interruption.')}
                </p>
              </>
            )}
            {onRenew && (
              <>
                <div className="h-px bg-white/5" />
                <button
                  onClick={onRenew}
                  className="w-full py-2.5 rounded-xl bg-amber-500 text-zinc-900 text-xs font-black hover:bg-amber-400 transition active:scale-95"
                >
                  💳 {membership.status === 'expired' ? t('Renew now') : t('Extend subscription')}
                </button>
              </>
            )}
          </div>

          <div className="pt-2">
            {!showPasswordChange ? (
              <button
                onClick={() => setShowPasswordChange(true)}
                className="w-full py-2 text-xs font-bold text-zinc-500 hover:text-amber-400 transition"
              >
                {t("Change Password")}
              </button>
            ) : (
              <div className="bg-white/3 border border-white/6 rounded-xl p-4 space-y-3 animate-fade-in">
                <p className="text-[10px] font-bold text-amber-500 uppercase tracking-widest">{t("Secure Password Update")}</p>
                
                <div className="space-y-2">
                  <input
                    type="password"
                    placeholder={t("Current Password")}
                    value={passwords.old}
                    onChange={e => setPasswords(p => ({ ...p, old: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <input
                    type="password"
                    placeholder={t("New Password")}
                    value={passwords.new}
                    onChange={e => setPasswords(p => ({ ...p, new: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <input
                    type="password"
                    placeholder={t("Confirm New Password")}
                    value={passwords.confirm}
                    onChange={e => setPasswords(p => ({ ...p, confirm: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                {passErr && <p className="text-[10px] text-red-400 font-bold">{passErr}</p>}
                {passSuccess && <p className="text-[10px] text-green-400 font-bold">✓ {t("Password updated successfully!")}</p>}

                <div className="flex gap-2 pt-1">
                  <Btn full size="sm" variant="dark" onClick={() => setShowPasswordChange(false)}>
                    {t("Cancel")}
                  </Btn>
                  <Btn 
                    full 
                    size="sm" 
                    onClick={handlePasswordUpdate} 
                    disabled={updatingPass || passSuccess}
                  >
                    {updatingPass ? t("Updating…") : t("Update")}
                  </Btn>
                </div>
              </div>
            )}
          </div>

          {profileErr && (
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold">
              <span>⚠</span> {profileErr}
            </div>
          )}

          <Btn full size="lg" onClick={handleSave} disabled={saving}>
            {saving ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                {t("Saving…")}
              </span>
            ) : (selectedFile || profile.name !== (user?.name || '') || profile.goal !== (user?.goal || '') || profile.whatsapp !== (user?.whatsapp || ''))
              ? `💾 ${t('Save Changes')}`
              : '✓ Done'}
          </Btn>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════
// LEADERBOARD VIEW
// ═══════════════════════════════════════════════════════════════
export function LeaderboardView({ userId }) {
  const { t } = useTranslation();
  const [leaders, setLeaders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const currentMonth = new Date().toLocaleDateString('en-US', { month: 'long' });

  async function fetchLeaders() {
    setLoading(true);
    setErrorMsg(null);
    // Use RPC function to bypass Row-Level Security 
    const { data, error } = await supabase.rpc('get_leaderboard');
    if (error) {
      console.error("Leaderboard fetch error:", error);
      // Never show raw DB errors to clients
      setErrorMsg('unavailable');
    }
    if (data) setLeaders(data);
    setLoading(false);
  }

  useEffect(() => {
    fetchLeaders();
  }, []);

  return (
    <div className="space-y-6">
      <div className="text-center animate-fade-in py-8">
        <h2 className="text-4xl font-black text-white mb-2" style={{ textShadow: `0 0 15px #F59E0B` }}>🏆 {t("Leaderboard")}</h2>
        <p className="text-sm text-zinc-400 max-w-sm mx-auto">{t("Top clients this month")} — {currentMonth}</p>
      </div>
      
      {loading ? (
        <LoadingView label={t("Loading rankings...")} rows={2} />
      ) : errorMsg ? (
        <ErrorBanner
          message={t("Rankings are unavailable right now. Please try again later.")}
          onRetry={fetchLeaders}
          className="max-w-sm mx-auto"
        />
      ) : leaders.length === 0 ? (
        <EmptyState
          icon="🏆"
          title={t("No rankings yet")}
          subtitle={t("Complete workouts this month to appear on the leaderboard.")}
        />
      ) : (
        <div className="space-y-3 px-2 pb-6">
          {leaders.map((u, i) => {
            const isTop3 = i < 3;
            const isMe = userId && u.id === userId;
            const sessions = u.monthly_sessions || 0;
            return (
              <div 
                key={u.id} 
                className={`flex items-center gap-4 p-4 rounded-2xl border transition-all animate-slide-up ${isMe ? 'border-amber-400/70 shadow-[0_0_18px_rgba(245,158,11,0.18)]' : ''} ${i===0 ? 'border-yellow-400 bg-yellow-400/10 scale-[1.02] shadow-[0_0_20px_rgba(250,204,21,0.2)]' : i===1 ? 'border-slate-300 bg-slate-300/10' : i===2 ? 'border-amber-700 bg-amber-700/10' : 'border-white/5 bg-zinc-900/50'}`}
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black ${isTop3 ? 'text-white' : 'text-zinc-500 bg-black/20'}`}
                     style={i===0 ? {textShadow: '0 0 10px #FACC15'} : {}}
                >
                  #{i + 1}
                </div>
                <AvatarCircle user={{ name: u.name, avatar_url: u.avatar_url }} size={44} />
                <div className="flex-1 min-w-0">
                  <p className={`font-black truncate ${i===0 ? 'text-yellow-400 text-xl' : 'text-white text-lg'}`}>
                    {u.name}
                    {isMe && <span className="ml-2 text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 align-middle">{t("You")}</span>}
                  </p>
                  <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold">{t("Goal:")} {u.weekly_workout_goal || 3} {t("sessions/wk")}</p>
                </div>
                <div className="flex flex-col items-end">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xl">💪</span>
                    <span className={`font-black text-3xl ${sessions > 0 ? 'text-emerald-400' : 'text-zinc-600'}`} style={sessions > 0 ? { textShadow: '0 0 16px rgba(16,185,129,0.4)' } : {}}>{sessions}</span>
                  </div>
                  <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest mt-0.5">{t("Workouts")}</p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

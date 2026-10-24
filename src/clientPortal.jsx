import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { S, DietView, ExerciseView, ChecklistView, Btn } from './App'
import { useTranslation } from './translations.jsx'
import { supabase } from './supabaseClient'
import {
  claimExistingPushSubscription,
  detachPushSubscription,
} from './pushNotifications'
import frontImg from './assets/front.png'
import sideImg from './assets/side.png'
import backImg from './assets/back.png'
import logoPremium from './assets/Neon _AT_ Fitness logo design.png'
import whatsappLogo from './assets/WhatsappLogoPNG.png'

// ═══════════════════════════════════════════════════════════════
// AVATAR HELPER
// ═══════════════════════════════════════════════════════════════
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
export function ClientPortal({ user: initialUser, users, plans, onLogout }) {
  const { t, lang } = useTranslation()
  const [tab, setTab] = useState(getInitialClientTab)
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
  const hasActiveSubscription = user?.subscription_end && new Date(user.subscription_end) >= new Date()
  const membershipTier = user?.membership_tier || (hasActiveSubscription ? 'pro' : 'free')
  const isProMember = membershipTier === 'pro'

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
    const newMsg = {
      senderId: user.id,
      senderName: user.name || 'Client',
      text: chatMsg.trim(),
      timestamp: new Date().toISOString()
    }
    
    // Save to local state immediately for snappy UI
    const updatedHistory = [...chatHistory, newMsg]
    setChatHistory(updatedHistory)
    setChatMsg('')
    
    // Upsert into Supabase (if row is missing, creates it. If it exists, overwrites history)
    try {
      await supabase.from('messages').upsert({
        client_id: user.id,
        history: updatedHistory,
        last_updated: new Date().toISOString()
      }, { onConflict: 'client_id' })
    } catch (err) {
      console.error('Failed to send message:', err)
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

  const unreadCount = chatHistory.filter(m => m.senderId !== user?.id).length

  // ─── Photo Progression Logic ───────────────────────────────
  const hasAnyCheckins = checkinEntries.length > 0
  const lastCheckinDate = hasAnyCheckins ? new Date(checkinEntries[checkinEntries.length - 1].date) : null
  const daysSinceLastUpload = lastCheckinDate ? Math.floor((new Date() - lastCheckinDate) / (1000 * 60 * 60 * 24)) : null
  const canUpload = !hasAnyCheckins || daysSinceLastUpload >= 7
  const isOverdue = daysSinceLastUpload !== null && daysSinceLastUpload >= 7
  const daysUntilNextUpload = hasAnyCheckins && daysSinceLastUpload < 7 ? (7 - daysSinceLastUpload) : 0
  // For the new client flow — show onboarding ONLY if no plan AND no checkins
  const isNewClient = (!plan || (!plan.diet?.length && !plan.training?.length)) && !hasAnyCheckins && !checkinLoading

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
            <AvatarCircle user={user} size={32} onClick={() => setProfileOpen(true)} />
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="text-xs font-bold text-zinc-500">
                  {t("Plan Active")}
                </span>
              </div>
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
        <ProfileModal user={user} onClose={() => setProfileOpen(false)} onUpdate={(updated) => setUser(prev => ({ ...prev, ...updated }))} />
      )}

      {/* Broadcast Banners */}
      {unreadBroadcasts.map(bc => (
        <div
          key={bc.id}
          className="flex-shrink-0 animate-slide-down"
          style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)' }}
        >
          <div className="max-w-xl mx-auto px-5 py-3 flex items-start gap-3">
            <span className="text-lg flex-shrink-0 mt-0.5">📢</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-white">{bc.text}</p>
              <p className="text-[10px] text-zinc-500 mt-1 font-bold">
                Coach · {formatTime(bc.date)}
              </p>
            </div>
            <button
              onClick={() => dismissBroadcast(bc.id)}
              className="text-zinc-500 hover:text-white text-sm font-black flex-shrink-0 transition p-1"
            >
              ✕
            </button>
          </div>
        </div>
      ))}

      {/* Training Change Notice Banners */}
      {trainingNotices.filter(n => !readNoticeIds.includes(n.id)).map(notice => (
        <div key={notice.id} className="flex-shrink-0 z-20 animate-slide-down">
          <div className="mx-4 mt-3 px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3 shadow-[0_0_24px_rgba(245,158,11,0.08)]">
            <span className="text-xl flex-shrink-0">🏋️</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-white leading-snug">Your training plan has been updated</p>
              <p className="text-xs text-amber-400/90 mt-0.5 leading-snug">{notice.message}</p>
              <button
                onClick={() => { setTab('training'); dismissTrainingNotice(notice.id); }}
                className="mt-2 text-[10px] font-black text-amber-500 uppercase tracking-wider hover:text-amber-400 transition"
              >
                View Training →
              </button>
            </div>
            <button
              onClick={() => dismissTrainingNotice(notice.id)}
              className="text-zinc-500 hover:text-white transition p-1 flex-shrink-0 text-sm font-black"
            >
              ✕
            </button>
          </div>
        </div>
      ))}

      {/* Weekly Check-Up Reminder Banner */}
      {hasAnyCheckins && daysSinceLastUpload >= 7 && (
        <div
          className="flex-shrink-0 animate-slide-down"
          style={{ background: isOverdue ? '#EF4444' : S.amber }}
        >
          <div className="max-w-xl mx-auto px-5 py-2.5 flex items-center justify-center gap-2 text-xs font-bold text-center">
            <span>📸</span>
            <span style={{ color: isOverdue ? 'white' : S.dark }}>
              {isOverdue
                ? 'Your weekly check-up is ready now.'
                : `Your next weekly check-up opens in ${Math.max(0, 7 - daysSinceLastUpload)} day(s).`}
            </span>
            <button
              onClick={() => setTab('photos')}
              className="ml-2 px-3 py-1 rounded-lg text-[10px] font-black bg-zinc-900/20 hover:bg-zinc-900/30 transition"
              style={{ color: isOverdue ? 'white' : S.dark }}
            >
              {t("Open Check Ups")}
            </button>
          </div>
        </div>
      )}

      {/* Inactivity Nudge Banner */}
      {(() => {
        const lastWorkout = user.last_workout_date ? new Date(user.last_workout_date) : new Date(user.created_at || new Date());
        const inactiveDays = Math.floor((new Date() - lastWorkout) / (1000 * 60 * 60 * 24));
        if (inactiveDays >= 4 && !isNewClient) {
          return (
            <div
              className="flex-shrink-0 animate-slide-down relative overflow-hidden"
              style={{ background: 'rgba(245, 158, 11, 0.15)', borderBottom: '1px solid rgba(245, 158, 11, 0.3)' }}
            >
              <div className="max-w-xl mx-auto px-5 py-3 flex items-center justify-center gap-3 text-xs font-bold text-center">
                <span className="text-xl">⚠️</span>
                <span className="text-amber-500">
                  {t(`Whoops! You haven't logged a workout in ${inactiveDays} days. Time to crush it! 💪`)}
                </span>
                <button
                  onClick={() => setTab('training')}
                  className="ml-2 px-3 py-1.5 rounded-lg text-[10px] font-black bg-amber-500/20 hover:bg-amber-500/30 text-amber-500 transition active:scale-95 uppercase tracking-widest whitespace-nowrap"
                >
                  {t("Resume Training")}
                </button>
              </div>
            </div>
          );
        }
        return null;
      })()}

      {/* Dynamic Coach AI Banner based on Habits */}
      {(() => {
        if (!checkinEntries || checkinEntries.length === 0) return null;
        const latestCheckin = checkinEntries[checkinEntries.length - 1];
        if (!latestCheckin.habits) return null;
        
        const daysSinceLogs = Math.floor((new Date() - new Date(latestCheckin.date)) / (1000 * 60 * 60 * 24));
        if (daysSinceLogs > 3) return null; // Old checkin data shouldn't drive current day readiness
        
        const { sleep, stress, diet } = latestCheckin.habits;
        
        if (stress >= 8 || sleep <= 4) {
          return (
            <div className="flex-shrink-0 animate-slide-down relative overflow-hidden" style={{ background: 'rgba(239, 68, 68, 0.15)', borderBottom: '1px solid rgba(239, 68, 68, 0.3)' }}>
              <div className="max-w-xl mx-auto px-5 py-3 flex items-center gap-3 text-xs font-bold">
                <span className="text-xl">🤖</span>
                <span className="text-red-400 leading-tight">
                  {t("Coach AI: Your recent check-in indicates high stress or poor sleep. Consider a lighter session today to prioritize recovery.")}
                </span>
              </div>
            </div>
          );
        } else if (diet >= 8 && sleep >= 7 && stress <= 4) {
          return (
            <div className="flex-shrink-0 animate-slide-down relative overflow-hidden" style={{ background: 'rgba(16, 185, 129, 0.15)', borderBottom: '1px solid rgba(16, 185, 129, 0.3)' }}>
              <div className="max-w-xl mx-auto px-5 py-3 flex items-center gap-3 text-xs font-bold">
                <span className="text-xl">⚡</span>
                <span className="text-emerald-400 leading-tight">
                  {t("Coach AI: Optimal recovery stats! You are primed to push hard and crush some personal records today! 🔥")}
                </span>
              </div>
            </div>
          );
        }
        return null;
      })()}

      {/* Subscription Disclaimer */}
      {(() => {
        if (!user.subscriptionEnd) return null;
        const endDt = new Date(user.subscriptionEnd);
        const nowDt = new Date();
        const diffTime = endDt - nowDt;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const isExpiring = diffDays <= 3;
        const isExpired = diffDays < 0;

        return (
          <div 
            className="flex-shrink-0 animate-slide-down overflow-hidden relative"
            style={{ 
              background: isExpired ? S.red : isExpiring ? S.amber : 'rgba(34, 211, 238, 0.1)', 
              color: isExpired || isExpiring ? 'white' : '#22D3EE',
              borderBottom: isExpired || isExpiring ? 'none' : '1px solid rgba(34, 211, 238, 0.2)'
            }}
          >
            {!isExpired && !isExpiring && (
              <div
                className="absolute inset-0 w-1/2 h-full bg-gradient-to-r from-transparent via-cyan-400/10 to-transparent skew-x-12"
                style={{
                  animation: 'slide-in-left-full 3s linear infinite',
                  opacity: 0.5
                }}
              />
            )}
            <div className="max-w-xl mx-auto px-5 py-2.5 flex items-center justify-center gap-2 text-xs font-bold text-center relative z-10">
              <span>{isExpired ? '⚠️' : '📅'}</span>
              <span className={!isExpired && !isExpiring ? "drop-shadow-[0_0_8px_rgba(34,211,238,0.4)]" : ""}>
                {isExpired 
                  ? 'Your subscription has expired. Please contact your coach to renew.' 
                  : `Subscription Disclaimer: You have ${diffDays} day${diffDays === 1 ? '' : 's'} remaining on your plan.`}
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
                {isProMember && tab === 'diet' && <DietView plan={plan} />}
                {isProMember && tab === 'training' && <ExerciseView plan={plan} user={user} />}
                {isProMember && tab === 'checklist' && <ChecklistView user={user} />}
                {tab === 'educate' && <EducateView isProMember={isProMember} />}
                {isProMember && tab === 'leaderboard' && <LeaderboardView />}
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
                {!isProMember && tab !== 'educate' && <ProLockedFeature featureName={TABS.find(item => item.id === tab)?.label || 'this feature'} />}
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
        onClick={() => setChatOpen(!chatOpen)}
        className={`fixed bottom-24 right-5 z-40 w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all active:scale-95 ${!chatOpen ? 'chat-fab-pulse' : ''}`}
        style={{ 
          background: chatOpen ? '#EF4444' : S.dark, 
          border: chatOpen ? 'none' : '1px solid rgba(34,211,238,0.5)'
        }}
      >
        <span className="text-2xl text-white">{chatOpen ? '✕' : '💬'}</span>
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
          {visibleTabs.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className="flex-1 flex flex-col items-center gap-0.5 pt-2 pb-1.5 rounded-xl transition-all"
            >
              <span
                className={`text-xl transition-transform duration-150 ${tab === t.id ? 'scale-110' : 'scale-100'}`}
              >
                {t.icon}
              </span>
              <span
                className={`text-xs font-black transition-colors ${tab === t.id ? '' : 'text-zinc-500'}`}
                style={tab === t.id ? { color: S.amber } : {}}
              >
                {t.label}
              </span>
              {tab === t.id && (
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
function ProLockedFeature({ featureName }) {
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

  function handleMouseMove(e) {
    const el = cardRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    const centerX = rect.width / 2
    const centerY = rect.height / 2
    // Max rotation of 25 degrees for obvious effect
    const rotateY = ((x - centerX) / centerX) * 25
    const rotateX = ((centerY - y) / centerY) * 25
    el.querySelector('.gyro-card-inner').style.setProperty('--ry', `${rotateY}deg`)
    el.querySelector('.gyro-card-inner').style.setProperty('--rx', `${rotateX}deg`)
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
          chest: Number(chest),
          waist: Number(waist),
          hips: Number(hips),
          arms: Number(arms),
          thighs: Number(thighs)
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
      alert("Failed to upload photos.")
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
  const canSubmit = allUploaded && Number(weight) > 0 && Number(chest) > 0 && Number(waist) > 0 && Number(hips) > 0 && Number(arms) > 0 && Number(thighs) > 0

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
            {t("Provide weight, measurements, and all 3 photos to continue")}
          </p>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PHOTO PROGRESSION TAB — Monthly upload cycle
// ═══════════════════════════════════════════════════════════════
function PhotoProgressionTab({ userId, userName, entries, canUpload, isOverdue, daysSinceLastUpload, daysUntilNextUpload }) {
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
          chest: Number(chest),
          waist: Number(waist),
          hips: Number(hips),
          arms: Number(arms),
          thighs: Number(thighs)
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
      alert("Failed to upload your weekly check-up")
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
  const canSubmit = allUploaded && Number(weight) > 0 && Number(chest) > 0 && Number(waist) > 0 && Number(hips) > 0 && Number(arms) > 0 && Number(thighs) > 0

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
                {t("Provide weight, measurements, and all 3 photos to continue")}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Past Uploads Timeline */}
      {entries.length > 0 && (
        <div className="space-y-3">
          <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold text-center">{t("Your Check-Up History")}</p>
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
              </div>
              <div className="grid grid-cols-3 gap-2">
                {['front', 'side', 'back'].map(view => (
                  <div key={view}>
                    {entry.photos?.[view] ? (
                      <img src={entry.photos[view]} alt={view} className="w-full h-32 object-cover rounded-xl border border-white/4" />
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
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// GROCERY LIST MODAL — Printable PDF Grocery List
// ═══════════════════════════════════════════════════════════════
function GroceryListModal({ plan, onClose }) {
  const { t } = useTranslation();
  const [prices, setPrices] = useState({})
  const [loadingPrices, setLoadingPrices] = useState(true)
  const [duration, setDuration] = useState(7)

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
              {/* Table */}
              <table className="w-full grocery-table min-w-[500px]" style={{ borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid rgba(255,255,255,0.1)' }}>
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
                  {groceryItems.map((item, i) => (
                    <tr
                      key={item.name}
                      style={{
                        borderBottom: '1px solid rgba(255,255,255,0.05)',
                        background: i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.05)',
                      }}
                    >
                      <td className="py-3 px-2">
                        <span className="text-sm font-bold text-zinc-100 capitalize" style={{ fontFamily: "'Outfit',sans-serif" }}>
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
                  ))}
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
function ProfileModal({ user, onClose, onUpdate }) {
  const { lang, changeLanguage, t } = useTranslation();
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
  const fileRef = useRef(null)

  const initials = getInitials(user?.name)

  function handleFileSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setSelectedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  async function handleSave() {
    setSaving(true)
    let finalUrl = previewUrl;

    try {
      if (selectedFile) {
        const fileExt = selectedFile.name.split(".").pop()
        const filePath = `avatars/${user.id}.${fileExt}`

        const { error: upErr } = await supabase.storage.from('checkin-photos').upload(filePath, selectedFile, { upsert: true })
        if (upErr) throw upErr

        const { data: urlData } = supabase.storage.from('checkin-photos').getPublicUrl(filePath)
        finalUrl = urlData.publicUrl + '?t=' + Date.now() // cache bust
        
        const { error: dbErr } = await supabase.from('users').update({ avatar_url: finalUrl }).eq('id', user.id)
        if (dbErr) throw dbErr
      }
      
      changeLanguage(selectedLang);
      onUpdate({ avatar_url: finalUrl });
      onClose();
    } catch (err) {
      console.error('Error saving profile:', err)
      alert("Failed to save settings. Please try again.")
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
              <span className="text-xs font-bold text-zinc-500">{t("Subscription Start")}</span>
              <span className="text-xs font-bold text-emerald-400">{formatDate(user?.subscriptionStart)}</span>
            </div>
            <div className="h-px bg-white/5" />
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-500">{t("Subscription End")}</span>
              <span className="text-xs font-bold text-amber-400">{formatDate(user?.subscriptionEnd)}</span>
            </div>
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

          <Btn full size="lg" onClick={handleSave} disabled={saving}>
            {saving ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                {t("Saving…")}
              </span>
            ) : selectedFile ? '💾 Save Photo' : '✓ Done'}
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
export function LeaderboardView() {
  const { t } = useTranslation();
  const [leaders, setLeaders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const currentMonth = new Date().toLocaleDateString('en-US', { month: 'long' });

  useEffect(() => {
    async function fetchLeaders() {
      // Use RPC function to bypass Row-Level Security 
      const { data, error } = await supabase.rpc('get_leaderboard');
      if (error) {
        console.error("Leaderboard fetch error:", error);
        setErrorMsg(error.message);
      }
      if (data) setLeaders(data);
      setLoading(false);
    }
    fetchLeaders();
  }, []);

  return (
    <div className="space-y-6">
      <div className="text-center animate-fade-in py-8">
        <h2 className="text-4xl font-black text-white mb-2" style={{ textShadow: `0 0 15px #F59E0B` }}>🏆 {t("Leaderboard")}</h2>
        <p className="text-sm text-zinc-400 max-w-sm mx-auto">{t("Top clients this month")} — {currentMonth}</p>
      </div>
      
      {loading ? (
        <div className="text-center text-amber-500 py-10 animate-pulse font-black uppercase tracking-widest text-xs">{t("Loading rankings...")}</div>
      ) : errorMsg ? (
        <div className="bg-red-500/10 border border-red-500/50 p-4 rounded-xl max-w-sm mx-auto text-center">
          <p className="text-red-400 font-bold text-sm mb-1">Database Error</p>
          <p className="text-red-300 text-xs">{errorMsg}</p>
          <p className="text-red-300 text-[10px] mt-2">Did you forget to run the updated SQL for get_leaderboard?</p>
        </div>
      ) : leaders.length === 0 ? (
        <div className="text-center text-zinc-500 py-10 font-bold text-sm">{t("No users found.")}</div>
      ) : (
        <div className="space-y-3 px-2 pb-6">
          {leaders.map((u, i) => {
            const isTop3 = i < 3;
            const sessions = u.monthly_sessions || 0;
            return (
              <div 
                key={u.id} 
                className={`flex items-center gap-4 p-4 rounded-2xl border transition-all animate-slide-up ${i===0 ? 'border-yellow-400 bg-yellow-400/10 scale-[1.02] shadow-[0_0_20px_rgba(250,204,21,0.2)]' : i===1 ? 'border-slate-300 bg-slate-300/10' : i===2 ? 'border-amber-700 bg-amber-700/10' : 'border-white/5 bg-zinc-900/50'}`}
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black ${isTop3 ? 'text-white' : 'text-zinc-500 bg-black/20'}`}
                     style={i===0 ? {textShadow: '0 0 10px #FACC15'} : {}}
                >
                  #{i + 1}
                </div>
                <AvatarCircle user={{ name: u.name, avatar_url: u.avatar_url }} size={44} />
                <div className="flex-1 min-w-0">
                  <p className={`font-black truncate ${i===0 ? 'text-yellow-400 text-xl' : 'text-white text-lg'}`}>{u.name}</p>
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

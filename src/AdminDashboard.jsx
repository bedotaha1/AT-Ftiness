import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { S, Tag, Btn, Field, AdminDietTab, AdminTrainingTab } from './App';
import { AvatarCircle, getInitials, LeaderboardView, getLatestWeekEnd } from './clientPortal';
import { useToast, LoadingView, EmptyState, useEscape } from './ui';
import { useTranslation } from './translations';
import { supabase } from './supabaseClient';
import emailjs from '@emailjs/browser';
import { AdminAITab } from './AdminAITab';
import { saveDiet, saveTraining } from './planStore';
import { invokeSendPush } from './sendPush';
import {
  DAILY_CHECKIN_QUESTIONS,
  getCheckinOption,
  getCheckinAnswerTone,
  checkinNeedsAttention,
  getYesterdayLocalDateString,
  formatCheckinDate,
} from './dailyCheckin';

const DAY_MS = 1000 * 60 * 60 * 24;

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getLastSignInDate(client) {
  return parseDate(client.last_sign_in_at || client.created_at);
}

function getDaysSince(date) {
  if (!date) return null;
  return Math.max(0, Math.floor((new Date() - date) / DAY_MS));
}

function formatLastSignIn(date) {
  if (!date) return 'No sign-in yet';
  const daysSince = getDaysSince(date);
  if (daysSince === 0) return 'Signed in today';
  return `Last sign-in: ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}
// ═══════════════════════════════════════════════════════════════
// ADMIN DASHBOARD — Root
// ═══════════════════════════════════════════════════════════════
export function AdminDashboard({ user, users, plans, setPlans, onUpdateUser, onDeleteUser, onLogout }) {
  const { t, fmt } = useTranslation();
  const [tab, setTab] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const clients = users.filter(u => u.role === 'client');
  const teamAccounts = users.filter(u => u.role !== 'client' && u.id !== user.id);
  const [selClient, setSelClient] = useState(clients[0]?.id || '');
  const [trainingViewMode, setTrainingViewMode] = useState('list');
  const [editingSplitId, setEditingSplitId] = useState(null);
  const [tempSplitName, setTempSplitName] = useState('');
  const [dietViewMode, setDietViewMode] = useState('list');
  const [editingDietId, setEditingDietId] = useState(null);
  const [tempDietName, setTempDietName] = useState('');
  const [draggedSplit, setDraggedSplit] = useState(null); // split object being dragged
  const [dropTargetId, setDropTargetId] = useState(null); // client id being hovered
  const [pendingAssign, setPendingAssign] = useState(null); // { split, client }
  const [assignPicker, setAssignPicker] = useState(null); // split being assigned by tap (touch-friendly)
  const [pendingDelete, setPendingDelete] = useState(null); // account being deleted
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  function openDeleteAccount(account) {
    setPendingDelete(account);
    setDeleteConfirmText('');
    setDeleting(false);
  }

  const deleteConfirmTarget = pendingDelete
    ? (pendingDelete.name || pendingDelete.email || '').trim()
    : '';
  const canConfirmDelete =
    !deleting &&
    deleteConfirmTarget.length > 0 &&
    deleteConfirmText.trim().toLowerCase() === deleteConfirmTarget.toLowerCase();

  async function confirmDeleteAccount() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    const ok = await onDeleteUser(pendingDelete.id);
    setDeleting(false);
    if (ok) {
      if (selClient === pendingDelete.id) setSelClient('');
      setPendingDelete(null);
      setDeleteConfirmText('');
    }
  }

  async function confirmAssignSplit() {
    if (!pendingAssign) return;
    const { split, client } = pendingAssign;
    const clientPlan = plans.find(p => p.id === client.id);
    const existingTraining = Array.isArray(clientPlan?.training) ? clientPlan.training : [];
    const newBlocks = JSON.parse(JSON.stringify(split.blocks));

    // Preserve individual exercises from current plan
    newBlocks.forEach(newBlock => {
      const existingBlock = existingTraining.find(b => b.dayOfWeek === newBlock.dayOfWeek && b.isBlock);
      if (!existingBlock) return;
      newBlock.days = (newBlock.days || []).map(newSession => {
        const existingSession = (existingBlock.days || []).find(s => s.sessionType === newSession.sessionType);
        if (!existingSession) return newSession;
        const individualExs = (existingSession.exercises || []).filter(ex => ex.isIndividual);
        return { ...newSession, exercises: [...(newSession.exercises || []), ...individualExs] };
      });
    });

    // Stamp the split name on the first block so the UI picks it up
    if (newBlocks.length > 0) {
      newBlocks[0] = { ...newBlocks[0], splitName: split.name };
    }

    await saveTraining(client.id, newBlocks, split.id);
    setPlans(prev => prev.map(p => p.id === client.id ? { ...p, training: newBlocks, active_split_id: split.id } : p));
    setPendingAssign(null);
  }
  
  useEffect(() => {
    if (!selClient && clients.length > 0) {
      setSelClient(clients[0].id);
    }
  }, [clients, selClient]);

  const selObj = clients.find(c => c.id === selClient);

  const NAV = [
    { id: t('overview'), icon: t('▦'), label: t("Overview") },
    { id: 'checkins', icon: '✅', label: t("Daily Check-ins") },
    { id: 'notifications', icon: '🔔', label: t("Push Notifications") },
    { id: 'health', icon: '🩺', label: t("Client Health") },
    { id: 'payments', icon: '💳', label: t("Payments") },
    { id: t('diet'), icon: t('🥗'), label: t("Diet Plans") },
    { id: t('training'), icon: t('💪'), label: t("Training") },
    { id: t('sessions'), icon: t('🟢'), label: t("Live Sessions") },
    { id: t('fooddb'), icon: t('🥩'), label: t("Food DB") },
    { id: t('library'), icon: t('📚'), label: t("Library") },
    { id: t('educate'), icon: t('📖'), label: t("Educate") },
    { id: t('grocery'), icon: t('🛒'), label: t("Grocery Prices") },
    { id: t('photos'), icon: t('📸'), label: t("Photo Progression") },
    { id: t('ai'), icon: t('✨'), label: t("AI Hub") },
    { id: t('leaderboard'), icon: t('🏆'), label: t("Leaderboard") },
    { id: t('inbox'), icon: t('💬'), label: t("Inbox") },
    { id: t('profile'), icon: t('⚙️'), label: t("Profile") }
  ];

  const Sidebar = () => (
    <div className="h-full flex flex-col lg:flex-col lg:h-full lg:w-full items-stretch" style={{ background: S.dark }}>
      {/* Brand - hidden on mobile icons bar */}
      <div className="hidden lg:block px-6 py-7 border-b border-white/6">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: S.amber }}
          >
            <span
              className="text-slate-900 font-black text-sm"
              style={{ fontFamily: "'Outfit',sans-serif" }}
            >
              AT
            </span>
          </div>
          <div>
            <p className="font-black text-white text-sm leading-tight">{t("AT Fitness")}</p>
            <p className="text-zinc-500 text-[10px] uppercase tracking-widest font-bold">{t("Coach Panel")}</p>
          </div>
        </div>
      </div>

      {/* Nav - horizontal on mobile, vertical on desktop */}
      <nav className="flex-1 flex lg:flex-col lg:px-4 py-3 lg:py-5 lg:space-y-1 overflow-x-auto scrollbar-hide">
        {NAV.map(n => (
          <button
            key={n.id}
            onClick={() => {
              setTab(n.id);
              if (n.id === 'training') setTrainingViewMode('list');
              if (n.id === 'diet') setDietViewMode('list');
              setSidebarOpen(false);
            }}
            className={`flex-shrink-0 lg:w-full flex flex-col lg:flex-row items-center gap-1 lg:gap-3 px-4 lg:px-4 py-2 lg:py-3 rounded-xl text-[10px] lg:text-sm font-bold transition-all ${tab === n.id
                ? 'lg:text-slate-900 text-amber-500'
                : t('text-zinc-500 hover:text-white lg:hover:bg-white/5')}`}
            style={tab === n.id && window.innerWidth >= 1024 ? { background: S.amber } : {}}
          >
            <span className="text-lg lg:text-base">{n.icon}</span>
            <span className="lg:block">{n.label}</span>
            {tab === n.id && window.innerWidth < 1024 && (
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-0.5 bg-amber-500 rounded-full" />
            )}
          </button>
        ))}
      </nav>

      {/* User - hidden on mobile icons bar */}
      <div className="hidden lg:block px-4 py-5 border-t border-white/6">
        <div className="flex items-center gap-3 mb-4">
          <AvatarCircle user={{ name: user.name, avatar_url: user.avatar_url }} size={36} />
          <div className="flex-1 min-w-0">
            <p className="text-white text-xs font-bold truncate">{user.name}</p>
            <p className="text-zinc-500 text-[10px] uppercase font-bold tracking-tighter">{t("Administrator")}</p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="w-full py-2.5 rounded-xl border border-white/6 text-zinc-500 text-[10px] font-bold hover:border-red-500/50 hover:text-red-400 transition uppercase tracking-widest"
        >
          {t("Sign Out")}
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="flex h-screen overflow-hidden"
      style={{ fontFamily: "'Outfit',sans-serif" }}
    >
      {/* Desktop sidebar */}
      <div className="hidden lg:block w-64 flex-shrink-0 h-full animate-slide-in-left-full">
        <Sidebar />
      </div>

      {/* Mobile Sidebar - Drawer Navigation */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-[100] flex animate-fade-in">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <div className="relative w-64 bg-zinc-950 h-full shadow-2xl">
            {/* Show top part including title on mobile drawer since we hid it in lg:block */}
            <div className="px-6 py-7 border-b border-white/6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ background: S.amber }}
                >
                  <span className="text-slate-900 font-black text-sm" style={{ fontFamily: "'Outfit',sans-serif" }}>AT</span>
                </div>
                <div>
                  <p className="font-black text-white text-sm leading-tight">{t("AT Fitness")}</p>
                  <p className="text-zinc-500 text-[10px] uppercase tracking-widest font-bold">{t("Coach Panel")}</p>
                </div>
              </div>
              <button 
                onClick={() => setSidebarOpen(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white bg-white/5"
              >
                ✕
              </button>
            </div>
            {/* Nav Links */}
            <nav className="flex flex-col px-4 py-5 space-y-1 overflow-y-auto" style={{ maxHeight: t('calc(100vh - 200px)') }}>
              {NAV.map(n => (
                <button
                  key={n.id}
                  onClick={() => {
                    setTab(n.id);
                    if (n.id === 'training') setTrainingViewMode('list');
                    if (n.id === 'diet') setDietViewMode('list');
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all ${tab === n.id
                      ? 'text-slate-900 text-amber-500 bg-amber-500'
                      : t('text-zinc-500 hover:text-white hover:bg-white/5')}`}
                  style={tab === n.id ? { color: S.dark } : {}}
                >
                  <span className="text-base">{n.icon}</span>
                  <span>{n.label}</span>
                </button>
              ))}
            </nav>
            {/* Logout Mobile */}
            <div className="absolute bottom-0 left-0 right-0 px-4 py-5 border-t border-white/6 bg-zinc-950">
              <button
                onClick={onLogout}
                className="w-full py-2.5 rounded-xl border border-white/6 text-zinc-500 text-[10px] font-bold hover:border-red-500/50 hover:text-red-400 transition uppercase tracking-widest"
              >
                {t("Sign Out")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main */}
      <div
        className="flex-1 flex flex-col overflow-hidden"
        style={{ background: S.bg }}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 bg-zinc-900 border-b border-white/6 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/5 flex-shrink-0"
            >
              ☰
            </button>
            <div className="min-w-0">
              <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest truncate">
                {NAV.find(n => n.id === tab)?.label}
              </p>
              <h1 className="text-base sm:text-xl font-black text-white -mt-0.5 truncate">
                {tab === 'overview'
                  ? 'Client Roster'
                  : tab === 'checkins'
                    ? 'Daily Check-ins'
                    : tab === 'notifications'
                      ? 'Push Notifications'
                      : tab === 'health'
                        ? 'Client Health'
                        : tab === 'payments'
                          ? 'Payments'
                          : tab === 'diet'
                    ? 'Diet Plan Builder'
                    : tab === 'training'
                      ? 'Training Plan Builder'
                      : tab === 'sessions'
                        ? 'Live Sessions'
                        : tab === 'fooddb'
                          ? 'Ingredient Database'
                          : tab === 'library'
                            ? 'Template Library'
                            : tab === 'educate'
                              ? 'Resource Manager'
                              : tab === 'grocery'
                                ? 'Grocery Price Manager'
                                : tab === 'photos'
                                  ? 'Photo Progression'
                                  : tab === 'ai'
                                    ? 'AI Hub'
                                    : tab === 'leaderboard'
                                      ? 'Leaderboard'
                                      : t('Communications Hub')}
              </h1>
            </div>
          </div>

          {/* Client selector for plan tabs (REMOVED) */}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="animate-fade-in">
              {/* Stats */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                {[
                  {
                    label: t('Total Clients'),
                    val: clients.length,
                    icon: t('👥'),
                    accent: true,
                  },
                  {
                    label: t('Active Diet Plans'),
                    val: clients.filter(
                      c => {
                        const diet = plans.find(p => p.id === c.id)?.diet;
                        if (!diet) return false;
                        if (Array.isArray(diet)) return diet.length > 0;
                        // Per-day object: check if any day has meals
                        return Object.values(diet).some(d => Array.isArray(d) && d.length > 0);
                      }
                    ).length,
                  },
                  {
                    label: t('Active Training'),
                    val: clients.filter(
                      c => (plans.find(p => p.id === c.id)?.training?.length || 0) > 0
                    ).length,
                  },
                  {
                    label: t('Total Meals'),
                    val: clients.reduce(
                      (a, c) => {
                        const diet = plans.find(p => p.id === c.id)?.diet;
                        if (!diet) return a;
                        if (Array.isArray(diet)) return a + diet.length;
                        // Per-day object: sum meals across all days
                        return a + Object.values(diet).reduce((s, d) => s + (Array.isArray(d) ? d.length : 0), 0);
                      },
                      0
                    ),
                  },
                ].map((s, i) => (
                  <div
                    key={i}
                    className="bg-zinc-900 rounded-2xl border border-white/6 p-5 animate-slide-up"
                    style={{ 
                      animationFillMode: t('both'), 
                      animationDelay: `${i * 0.1}s`,
                      ...(s.accent ? { borderColor: S.amber, background: S.amberBg } : {}) 
                    }}
                  >
                    <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest mb-1">
                      {s.label}
                    </p>
                    <p
                      className="text-4xl font-black"
                      style={{ color: s.accent ? S.amber : S.text }}
                    >
                      {s.val}
                    </p>
                  </div>
                ))}
              </div>

              {/* Client table */}
              <div className="bg-zinc-900 rounded-2xl border border-white/6 overflow-hidden">
                <div className="px-4 sm:px-6 py-4 border-b border-white/4 flex items-center justify-between">
                  <h3 className="font-black text-white">{t("All Clients")}</h3>
                  <Tag color="slate">{clients.length} {t('registered')}</Tag>
                </div>
                <div className="divide-y divide-stone-100">
                  {clients.map((c, i) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center gap-3 sm:gap-4 px-4 sm:px-6 py-4 hover:bg-white/3 transition animate-slide-up"
                      style={{ animationFillMode: t('both'), animationDelay: `${i * 0.05}s` }}
                    >
                      <AvatarCircle user={c} size={44} />
                      <div className="flex-1 min-w-[180px]">
                        <p className="font-black text-white">{c.name}</p>
                        <p className="text-xs text-zinc-500 mb-2">
                          {c.email} · {c.goal || t('No goal set')} · {c.weight}
                        </p>
                        
                        {/* Subscription Editor */}
                        <div className="mt-1 bg-white/3 p-2.5 rounded-xl border border-white/6">
                          <div className="flex flex-wrap items-center gap-2 mb-2">
                            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{t('Access:')}</label>
                            {['free', 'pro'].map(tier => (
                              <button
                                key={tier}
                                className={`px-3 py-1 text-[10px] font-black rounded-lg border transition-all uppercase ${
                                  (c.membership_tier || (c.subscription_end && new Date(c.subscription_end) >= new Date() ? 'pro' : 'free')) === tier
                                    ? tier === 'pro'
                                      ? 'bg-amber-500 text-zinc-950 border-amber-400'
                                      : 'bg-zinc-700 text-white border-zinc-500'
                                    : 'bg-zinc-900 border-white/6 text-zinc-400 hover:border-amber-400'
                                }`}
                                onClick={() => onUpdateUser(c.id, { membership_tier: tier })}
                              >
                                {tier}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mb-2">
                            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{t('Start:')}</label>
                            <input 
                              type="date" 
                              className="bg-zinc-900 border border-white/6 text-xs rounded-lg px-2 py-1 text-zinc-400 focus:outline-none focus:border-amber-400"
                              value={c.subscription_start ? c.subscription_start.split("T")[0] : ''}
                            onChange={(e) => {
                                const [y, m, d] = e.target.value.split("-").map(Number);
                                const startISO = new Date(Date.UTC(y, m - 1, d)).toISOString();
                                onUpdateUser(c.id, { subscription_start: startISO });
                              }}
                            />
                            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider ml-1">{t('Duration:')}</label>
                            {[
                              { label: '1M', months: 1 },
                              { label: '2M', months: 2 },
                              { label: '3M', months: 3 },
                              { label: '6M', months: 6 },
                              { label: '1Y', months: 12 },
                            ].map(dur => (
                              <button
                                key={dur.label}
                                className="px-2 py-1 text-[10px] font-black rounded-lg border transition-all hover:border-amber-400 hover:bg-amber-500/10 hover:text-amber-400 bg-zinc-900 border-white/6 text-zinc-400"
                                onClick={() => {
                                  // Use the start date, or default to today
                                  const startStr = c.subscription_start ? c.subscription_start.split("T")[0] : new Date().toISOString().split("T")[0];
                                  const [y, m, d] = startStr.split("-").map(Number);
                                  // Build dates using UTC to avoid timezone shifts
                                  const startISO = new Date(Date.UTC(y, m - 1, d)).toISOString();
                                  const endISO = new Date(Date.UTC(y, m - 1 + dur.months, d)).toISOString();
                                  onUpdateUser(c.id, { 
                                    subscription_start: startISO, 
                                    subscription_end: endISO 
                                  });
                                }}
                              >
                                {dur.label}
                              </button>
                            ))}
                          </div>
                          {c.subscription_end && (
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{t('Ends:')}</span>
                              <span className="text-xs text-zinc-300 font-bold">{new Date(c.subscription_end).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
                              {(() => {
                                const endDt = new Date(c.subscription_end);
                                const nowDt = new Date();
                                const diffDays = Math.ceil((endDt - nowDt) / (1000 * 60 * 60 * 24));
                                return (
                                  <Tag color={diffDays < 0 ? 'red' : diffDays <= 3 ? 'amber' : 'green'}>
                                    {diffDays < 0 ? t('Expired') : `${diffDays} ${t('days left')}`}
                                  </Tag>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                        {/* Weekly Workout Goal Editor */}
                        <div className="mt-1 bg-white/3 p-2.5 rounded-xl border border-white/6 flex flex-wrap items-center gap-2">
                          <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{t('Weekly Workout Goal:')}</label>
                          <input
                            type="number"
                            min="1"
                            max="7"
                            className="bg-zinc-900 border border-white/6 text-xs rounded-lg px-2 py-1 text-zinc-400 focus:outline-none focus:border-amber-400 w-16"
                            value={c.weekly_workout_goal || 3}
                            onChange={(e) => onUpdateUser(c.id, { weekly_workout_goal: parseInt(e.target.value) || 3 })}
                          />
                          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{t('sessions/week')}</span>
                        </div>
                      </div>
                      <div className="hidden sm:flex flex-wrap gap-2">
                        {(() => {
                          const diet = plans.find(p => p.id === c.id)?.diet;
                          let mealCount = 0;
                          if (Array.isArray(diet)) mealCount = diet.length;
                          else if (diet && typeof diet === 'object') mealCount = Object.values(diet).reduce((s, d) => s + (Array.isArray(d) ? d.length : 0), 0);
                          return (
                            <Tag color={mealCount > 0 ? t('green') : t('slate')}>
                              {mealCount} {t('meals')}
                            </Tag>
                          );
                        })()}
                        <Tag
                          color={plans.find(p => p.id === c.id)?.training?.length ? 'amber' : 'slate'}
                        >
                          {plans.find(p => p.id === c.id)?.training?.length || 0} {t('exercises')}
                        </Tag>
                        {(() => {
                          const lastSignIn = getLastSignInDate(c);
                          const inactiveDays = getDaysSince(lastSignIn);
                          if (inactiveDays === null) {
                            return <Tag color="slate">{t("No sign-in yet")}</Tag>;
                          }
                          return (
                            <Tag color={inactiveDays >= 7 ? "red" : inactiveDays >= 1 ? "amber" : "green"}>
                              {t(formatLastSignIn(lastSignIn))}
                            </Tag>
                          );
                        })()}
                      </div>
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-1.5 w-full sm:w-auto sm:ml-auto">
                        <Btn
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelClient(c.id);
                            setTab('diet');
                          }}
                        >
                          {t("Diet")}
                        </Btn>
                        <Btn
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelClient(c.id);
                            setTab('training');
                          }}
                        >
                          {t("Training")}
                        </Btn>
                        {(() => {
                          const lastSignIn = getLastSignInDate(c);
                          const inactiveDays = getDaysSince(lastSignIn);
                          const needsNudge = inactiveDays >= 4;
                          
                          return c.whatsapp && (
                            <Btn
                              variant={needsNudge ? "amber" : "green"}
                              size="sm"
                              className={needsNudge ? "animate-pulse-soft inline-flex items-center gap-1 shadow-lg shadow-amber-500/20" : ""}
                              onClick={() => {
                                const defaultMsg = `Hi ${c.name}! 💪 Your coach has an update for you on AT Fitness. Check your portal!`;
                                const nudgeMsg = `Hey ${c.name}! We noticed you haven't signed in to AT Fitness in ${inactiveDays} days. Everything okay? Let's get back on track! 💪`;
                                const msg = encodeURIComponent(needsNudge ? nudgeMsg : defaultMsg)
                                window.open(`https://wa.me/${c.whatsapp.replace(/[^\d]/g, '')}?text=${msg}`, '_blank')
                              }}
                            >
                              {needsNudge ? t(`🚨 Nudge (${inactiveDays}d)`) : t("💬 WhatsApp")}
                            </Btn>
                          );
                        })()}
                        <Btn
                          variant="dark"
                          size="sm"
                          onClick={() => {
                            emailjs.send(
                              'service_391iuws',
                              'template_jn216af',
                              {
                                to_email: c.email,
                                to_name: c.name,
                                message: `Hi ${c.name}! 💪 Your coach has an update for you. Check your AT Fitness portal for the latest changes to your plan!`,
                              },
                              'emIx2vjPvAIjhEeY-'
                            ).then(() => {
                              alert(`✅ Email sent to ${c.name}!`)
                            }).catch(err => {
                              console.error('Email error:', err)
                              alert(`❌ Failed to send email to ${c.name}`)
                            })
                          }}
                        >
                          {t("📧 Email")}
                        </Btn>
                        {c.id !== user.id && (
                          <Btn
                            variant="danger"
                            size="sm"
                            onClick={() => openDeleteAccount(c)}
                          >
                            🗑️ {t("Delete")}
                          </Btn>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Team accounts (coaches/admins other than you) */}
              {teamAccounts.length > 0 && (
                <div className="bg-zinc-900 rounded-2xl border border-white/6 overflow-hidden mt-6">
                  <div className="px-4 sm:px-6 py-4 border-b border-white/4 flex items-center justify-between">
                    <h3 className="font-black text-white">{t("Team Accounts")}</h3>
                    <Tag color="slate">{teamAccounts.length} {t('accounts')}</Tag>
                  </div>
                  <div className="divide-y divide-stone-100">
                    {teamAccounts.map(a => (
                      <div key={a.id} className="flex flex-wrap items-center gap-3 sm:gap-4 px-4 sm:px-6 py-4 hover:bg-white/3">
                        <AvatarCircle user={a} size={44} />
                        <div className="flex-1 min-w-0">
                          <p className="font-black text-white">{a.name}</p>
                          <p className="text-xs text-zinc-500">
                            {a.email} · {a.role === 'admin' ? t('Administrator') : t('Coach')}
                          </p>
                        </div>
                        <Btn
                          variant="danger"
                          size="sm"
                          onClick={() => openDeleteAccount(a)}
                        >
                          🗑️ {t("Delete")}
                        </Btn>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DAILY CHECK-INS */}
          {tab === 'checkins' && (
            <div className="animate-fade-in">
              <AdminDailyCheckinsTab clients={clients} />
            </div>
          )}

          {/* PUSH NOTIFICATIONS */}
          {tab === 'notifications' && (
            <div className="animate-fade-in">
              <AdminPushNotificationsTab clients={clients} />
            </div>
          )}

          {/* CLIENT HEALTH */}
          {tab === 'health' && (
            <div className="animate-fade-in">
              <AdminClientHealthTab user={user} />
            </div>
          )}

          {/* PAYMENTS */}
          {tab === 'payments' && (
            <div className="animate-fade-in">
              <AdminPaymentsTab user={user} clients={clients} />
            </div>
          )}

          {/* DIET PLANS */}
          {tab === 'diet' && (
            <div className="animate-fade-in space-y-4">
              {dietViewMode === 'list' ? (
                <div className="bg-zinc-900 rounded-2xl border border-white/6 p-4 sm:p-6 overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/10 text-xs text-zinc-500 uppercase tracking-widest">
                        <th className="pb-3 px-2 font-bold w-1/3">{t("Client")}</th>
                        <th className="pb-3 px-2 font-bold w-1/3">{t("Current Diet")}</th>
                        <th className="pb-3 px-2 font-bold w-1/4">{t("Last Modified")}</th>
                        <th className="pb-3 px-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {clients.map(c => {
                        const clientPlan = plans.find(p => p.id === c.id) || {}
                        const rawDiet = clientPlan.diet
                        
                        let dMealsCount = 0;
                        if (rawDiet) {
                          if (Array.isArray(rawDiet)) {
                            dMealsCount = rawDiet.length;
                          } else {
                            dMealsCount = (rawDiet.everyday?.length || 0) + 
                              Object.values(rawDiet).filter(v => Array.isArray(v) && v !== rawDiet.everyday).reduce((acc, v) => acc + v.length, 0)
                          }
                        }
                        
                        const defaultDietName = dMealsCount > 0 ? `${dMealsCount}-Meal Diet` : t('No active diet')
                        const displayDietName = (rawDiet && !Array.isArray(rawDiet) && rawDiet.planName) ? rawDiet.planName : defaultDietName
                        const lastMod = clientPlan.updated_at ? new Date(clientPlan.updated_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : t('Unknown')
                        return (
                          <tr key={c.id} className="group hover:bg-white/[0.02] transition-colors cursor-pointer" onClick={() => { setSelClient(c.id); setDietViewMode('detail') }}>
                            <td className="py-4 px-2">
                              <div className="flex items-center gap-3">
                                <AvatarCircle user={{ name: c.name, avatar_url: c.avatar_url }} size={32} />
                                <span className="font-bold text-white group-hover:text-amber-400 transition-colors">{c.name}</span>
                              </div>
                            </td>
                            <td className="py-4 px-2 text-sm text-zinc-300" onClick={(e) => e.stopPropagation()}>
                              {editingDietId === c.id ? (
                                <input
                                  autoFocus
                                  className="bg-zinc-800 text-white border border-amber-500 rounded px-2 py-1 text-xs w-full outline-none focus:ring-1 focus:ring-amber-500"
                                  value={tempDietName}
                                  onChange={(e) => setTempDietName(e.target.value)}
                                  onBlur={() => {
                                    if (tempDietName !== displayDietName) {
                                      const updatedDiet = Array.isArray(rawDiet) ? { everyday: rawDiet, planName: tempDietName } : { ...(rawDiet || {}), planName: tempDietName };
                                      saveDiet(c.id, updatedDiet)
                                        .then(() => {})
                                        .catch(err => console.error('Error saving diet name:', err));
                                      setPlans(plans.map(p => p.id === c.id ? { ...p, diet: updatedDiet, updated_at: new Date().toISOString() } : p))
                                    }
                                    setEditingDietId(null)
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      if (tempDietName !== displayDietName) {
                                        const updatedDiet = Array.isArray(rawDiet) ? { everyday: rawDiet, planName: tempDietName } : { ...(rawDiet || {}), planName: tempDietName };
                                        saveDiet(c.id, updatedDiet)
                                          .then(() => {})
                                          .catch(err => console.error('Error saving diet name:', err));
                                        setPlans(plans.map(p => p.id === c.id ? { ...p, diet: updatedDiet, updated_at: new Date().toISOString() } : p))
                                      }
                                      setEditingDietId(null)
                                    } else if (e.key === 'Escape') {
                                      setEditingDietId(null)
                                    }
                                  }}
                                />
                              ) : (
                                <div 
                                  className="flex items-center gap-2 group/edit cursor-text w-full py-1"
                                  onClick={() => {
                                    setTempDietName(displayDietName)
                                    setEditingDietId(c.id)
                                  }}
                                >
                                  <span>{displayDietName}</span>
                                  <span className="opacity-0 group-hover/edit:opacity-100 text-amber-500 text-xs transition-opacity">✎</span>
                                </div>
                              )}
                            </td>
                            <td className="py-4 px-2 text-sm text-zinc-500">{lastMod}</td>
                            <td className="py-4 px-2 text-right">
                              <button
                                className="px-3 py-1.5 rounded-lg border border-white/10 text-xs font-bold text-zinc-400 group-hover:border-amber-500/50 group-hover:text-amber-500 transition-all uppercase tracking-widest whitespace-nowrap"
                              >
                                {t("Manage Plan")}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : selObj && (
                <div className="space-y-4">
                  <button 
                    onClick={() => setDietViewMode('list')}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl border border-white/10 text-sm font-bold text-zinc-400 hover:text-white hover:border-white/20 hover:bg-white/5 transition-all w-fit"
                  >
                    <span>⬅</span> {t("Back to Client List")}
                  </button>
                  <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
                    <AdminDietTab
                      clientId={selClient}
                      clientName={selObj.name}
                      plans={plans}
                      setPlans={setPlans} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TRAINING */}
          {tab === 'training' && (
            <div className="animate-fade-in space-y-5">
              {trainingViewMode === 'list' ? (
                <>
                  {/* Draggable Full Splits Panel */}
                  {(() => {
                    const systemPlan = plans.find(p => p.id === 'system_templates_001');
                    const fullSplits = Array.isArray(systemPlan?.training?.full_splits) ? systemPlan.training.full_splits : [];
                    if (fullSplits.length === 0) return null;
                    return (
                      <div className="bg-zinc-900/60 border border-white/6 rounded-2xl p-4">
                        <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-3">🏋️ {t('Drag a Full Split onto a client, or tap Assign')}</p>
                        <div className="flex flex-wrap gap-3">
                          {fullSplits.map(split => {
                            const activeDays = split.blocks?.filter(b => b.isBlock && b.days?.length > 0)?.length || 0;
                            const isDragging = draggedSplit?.id === split.id;
                            return (
                              <div
                                key={split.id}
                                draggable
                                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'copy'; setDraggedSplit(split); }}
                                onDragEnd={() => setDraggedSplit(null)}
                                className={`cursor-grab active:cursor-grabbing flex flex-col justify-between px-4 py-3 rounded-xl border transition-all select-none ${
                                  isDragging
                                    ? 'bg-amber-500/20 border-amber-500/60 opacity-70 scale-95'
                                    : 'bg-black/40 border-white/10 hover:border-amber-500/40 hover:bg-amber-500/5 hover:shadow-[0_0_12px_rgba(245,158,11,0.08)]'
                                }`}
                                style={{ minWidth: 140 }}
                              >
                                <div className="flex items-center gap-2 mb-1.5">
                                  <svg className="w-3.5 h-3.5 text-zinc-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8h16M4 16h16" /></svg>
                                  <span className="font-black text-white text-sm">{split.name}</span>
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 border border-amber-500/20">{split.cycleLength || 7}D</span>
                                  <span className="text-[10px] text-zinc-500">{activeDays} training days</span>
                                </div>
                                <button
                                  onClick={() => setAssignPicker(split)}
                                  className="mt-2.5 w-full py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400 text-xs font-black hover:bg-amber-500/25 transition active:scale-95"
                                >
                                  📲 {t('Assign')}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Clients Table — 50vh scrollable */}
                  <div className="bg-zinc-900 rounded-2xl border border-white/6 overflow-hidden">
                    <div className="px-6 pt-5 pb-3 border-b border-white/6">
                      <h3 className="font-black text-white text-base">{t('Clients')}</h3>
                      {draggedSplit && <p className="text-xs text-amber-400/80 mt-1 animate-pulse">{t('Drop on a client row to assign')} <span className="font-bold">{draggedSplit.name}</span></p>}
                    </div>
                    <div className="overflow-auto" style={{ maxHeight: '50vh' }}>
                      <table className="w-full min-w-[600px] text-left border-collapse">
                        <thead className="sticky top-0 bg-zinc-900 z-10">
                          <tr className="border-b border-white/10 text-xs text-zinc-500 uppercase tracking-widest">
                            <th className="py-3 px-6 font-bold w-1/3">{t('Client')}</th>
                            <th className="py-3 px-6 font-bold w-1/3">{t('Current Split')}</th>
                            <th className="py-3 px-6 font-bold w-1/4">{t('Last Modified')}</th>
                            <th className="py-3 px-6"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {clients.map(c => {
                            const clientPlan = plans.find(p => p.id === c.id) || {};
                            let tDaysCount = 0;
                            (clientPlan.training || []).forEach(b => {
                              if (b.isBlock && b.days) { tDaysCount += b.days.filter(d => d.exercises?.length > 0).length; }
                              else if (b.exercises?.length > 0) { tDaysCount += 1; }
                            });
                            const defaultSplitName = tDaysCount > 0 ? `${tDaysCount}-Day Split` : t('No active split');
                            const displaySplitName = clientPlan.training?.[0]?.splitName || defaultSplitName;
                            const lastMod = clientPlan.updated_at ? new Date(clientPlan.updated_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : t('Unknown');
                            const isDropTarget = dropTargetId === c.id && !!draggedSplit;
                            return (
                              <tr
                                key={c.id}
                                className={`group transition-colors cursor-pointer ${
                                  isDropTarget
                                    ? 'bg-amber-500/10 border-b border-amber-500/30'
                                    : 'hover:bg-white/[0.02]'
                                }`}
                                onClick={() => { setSelClient(c.id); setTrainingViewMode('detail'); }}
                                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropTargetId(c.id); }}
                                onDragLeave={() => setDropTargetId(null)}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  setDropTargetId(null);
                                  if (draggedSplit) setPendingAssign({ split: draggedSplit, client: c });
                                  setDraggedSplit(null);
                                }}
                              >
                                <td className="py-4 px-6">
                                  <div className="flex items-center gap-3">
                                    <AvatarCircle user={{ name: c.name, avatar_url: c.avatar_url }} size={32} />
                                    <span className="font-bold text-white group-hover:text-amber-400 transition-colors">{c.name}</span>
                                    {isDropTarget && <span className="text-xs font-black text-amber-400 animate-pulse">Drop here ↓</span>}
                                  </div>
                                </td>
                                <td className="py-4 px-6 text-sm text-zinc-300" onClick={(e) => e.stopPropagation()}>
                                  {editingSplitId === c.id ? (
                                    <input
                                      autoFocus
                                      className="bg-zinc-800 text-white border border-amber-500 rounded px-2 py-1 text-xs w-full outline-none focus:ring-1 focus:ring-amber-500"
                                      value={tempSplitName}
                                      onChange={(e) => setTempSplitName(e.target.value)}
                                      onBlur={() => {
                                        if (tempSplitName !== displaySplitName) {
                                          const updatedTraining = [...(clientPlan.training || [])];
                                          if (updatedTraining.length === 0) updatedTraining.push({ id: 'b1', isBlock: true, name: 'Block 1', days: [], splitName: tempSplitName });
                                          else updatedTraining[0] = { ...updatedTraining[0], splitName: tempSplitName };
                                          saveTraining(c.id, updatedTraining, clientPlan?.active_split_id || null).catch(err => console.error('Error saving split name:', err));
                                          setPlans(plans.map(p => p.id === c.id ? { ...p, training: updatedTraining } : p));
                                        }
                                        setEditingSplitId(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          if (tempSplitName !== displaySplitName) {
                                            const updatedTraining = [...(clientPlan.training || [])];
                                            if (updatedTraining.length === 0) updatedTraining.push({ id: 'b1', isBlock: true, name: 'Block 1', days: [], splitName: tempSplitName });
                                            else updatedTraining[0] = { ...updatedTraining[0], splitName: tempSplitName };
                                            saveTraining(c.id, updatedTraining, clientPlan?.active_split_id || null).catch(err => console.error('Error saving split name:', err));
                                            setPlans(plans.map(p => p.id === c.id ? { ...p, training: updatedTraining } : p));
                                          }
                                          setEditingSplitId(null);
                                        } else if (e.key === 'Escape') setEditingSplitId(null);
                                      }}
                                    />
                                  ) : (
                                    <div className="flex items-center gap-2 group/edit cursor-text w-full py-1" onClick={() => { setTempSplitName(displaySplitName); setEditingSplitId(c.id); }}>
                                      <span>{displaySplitName}</span>
                                      <span className="opacity-0 group-hover/edit:opacity-100 text-amber-500 text-xs transition-opacity">✎</span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-4 px-6 text-sm text-zinc-500">{lastMod}</td>
                                <td className="py-4 px-6 text-right">
                                  <button className="px-3 py-1.5 rounded-lg border border-white/10 text-xs font-bold text-zinc-400 group-hover:border-amber-500/50 group-hover:text-amber-500 transition-all uppercase tracking-widest whitespace-nowrap">
                                    {t('Manage Plan')}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Assign-by-tap Picker — touch-friendly alternative to drag & drop */}
                  {assignPicker && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in" onClick={() => setAssignPicker(null)}>
                      <div className="bg-zinc-900 border border-white/10 rounded-2xl p-5 w-full max-w-sm shadow-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <h3 className="text-lg font-black text-white truncate">{fmt('Assign {name}', { name: assignPicker.name })}</h3>
                          <button onClick={() => setAssignPicker(null)} className="w-8 h-8 flex-shrink-0 flex items-center justify-center rounded-lg bg-white/5 text-zinc-400 hover:text-white transition">✕</button>
                        </div>
                        <p className="text-sm text-zinc-400 mb-3">{t('Choose the client who should receive this program.')}</p>
                        <div className="space-y-2 overflow-y-auto custom-scrollbar pr-1">
                          {clients.length === 0 && (
                            <p className="text-center text-sm text-zinc-500 py-4">{t('No clients yet')}</p>
                          )}
                          {clients.map(c => {
                            const clientPlan = plans.find(p => p.id === c.id) || {};
                            let tDaysCount = 0;
                            (clientPlan.training || []).forEach(b => {
                              if (b.isBlock && b.days) { tDaysCount += b.days.filter(d => d.exercises?.length > 0).length; }
                              else if (b.exercises?.length > 0) { tDaysCount += 1; }
                            });
                            const defaultSplitName = tDaysCount > 0 ? `${tDaysCount}-Day Split` : t('No active split');
                            const displaySplitName = clientPlan.training?.[0]?.splitName || defaultSplitName;
                            return (
                              <button
                                key={c.id}
                                onClick={() => { setPendingAssign({ split: assignPicker, client: c }); setAssignPicker(null); }}
                                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl border border-white/8 bg-black/40 hover:border-amber-500/50 hover:bg-amber-500/5 active:scale-[0.98] transition text-start"
                              >
                                <AvatarCircle user={{ name: c.name, avatar_url: c.avatar_url }} size={36} />
                                <div className="flex-1 min-w-0">
                                  <p className="font-bold text-white truncate">{c.name}</p>
                                  <p className="text-[11px] text-zinc-500 truncate">{displaySplitName}</p>
                                </div>
                                <span className="text-xs font-black text-amber-500 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 whitespace-nowrap">{t('Assign')}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Confirm Assign Modal */}
                  {pendingAssign && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
                      <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
                        <div className="text-2xl mb-3">🏋️</div>
                        <h3 className="text-lg font-black text-white mb-1">{t('Assign Split?')}</h3>
                        <p className="text-sm text-zinc-400 mb-2">
                          Assign <span className="text-amber-400 font-bold">{pendingAssign.split.name}</span> to <span className="text-white font-bold">{pendingAssign.client.name}</span>?
                        </p>
                        <p className="text-xs text-emerald-400/80 bg-emerald-500/5 border border-emerald-500/20 rounded-xl px-3 py-2 mb-5">
                          ⚡ Individual exercises will be preserved.
                        </p>
                        <div className="flex gap-3">
                          <button onClick={() => setPendingAssign(null)} className="flex-1 py-2.5 rounded-xl border border-white/10 text-zinc-400 hover:text-white text-sm font-bold transition">
                            {t('Cancel')}
                          </button>
                          <button onClick={confirmAssignSplit} className="flex-1 py-2.5 rounded-xl bg-amber-500 text-slate-900 font-black text-sm hover:bg-amber-400 transition shadow-[0_0_16px_rgba(245,158,11,0.2)]">
                            {t('Assign')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : selObj && (
                <div className="space-y-4">
                  <button
                    onClick={() => setTrainingViewMode('list')}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl border border-white/10 text-sm font-bold text-zinc-400 hover:text-white hover:border-white/20 hover:bg-white/5 transition-all w-fit"
                  >
                    <span>⬅</span> {t('Back to Client List')}
                  </button>
                  <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
                    <AdminTrainingTab
                      clientId={selClient}
                      clientName={selObj.name}
                      plans={plans}
                      setPlans={setPlans} />
                  </div>
                </div>
              )}
            </div>
          )}
          {/* LIBRARY */}
          {tab === 'library' && (
            <div className="animate-fade-in">
              <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
                <TemplateLibraryTab 
                  plans={plans} 
                  setPlans={setPlans}
                  clients={clients}
                />
              </div>
            </div>
          )}

          {/* FOOD DATABASE */}
          {tab === 'fooddb' && (
            <div className="animate-fade-in">
              <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
                <AdminFoodLibraryTab />
              </div>
            </div>
          )}

          {/* INBOX */}
          {tab === 'inbox' && (
            <div className="animate-fade-in">
              <AdminInboxTab
                user={user}
                clients={clients}
              />
            </div>
          )}

          {/* GROCERY PRICES */}
          {tab === 'grocery' && (
            <div className="animate-fade-in">
              <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
                <AdminGroceryPricesTab plans={plans} />
              </div>
            </div>
          )}

          {/* EDUCATE */}
          {tab === 'educate' && (
            <div className="animate-fade-in">
              <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
                <AdminEducateTab />
              </div>
            </div>
          )}

          {/* PHOTO PROGRESSION */}
          {tab === 'photos' && (
            <div className="animate-fade-in">
              <AdminPhotoProgressionTab clients={clients} />
            </div>
          )}

          {/* LIVE SESSIONS */}
          {tab === 'sessions' && (
            <div className="animate-fade-in">
              <SessionsPanel clients={clients} plans={plans} />
            </div>
          )}

          {/* PROFILE */}
          {tab === 'profile' && (
            <div className="animate-fade-in">
              <AdminProfileTab user={user} onUpdateUser={onUpdateUser} />
            </div>
          )}

          {/* AI HUB */}
          {/* LEADERBOARD */}
          {tab === 'leaderboard' && (
            <div className="animate-fade-in">
              <LeaderboardView />
            </div>
          )}

          {tab === 'ai' && (
            <div className="animate-fade-in">
              <AdminAITab clients={clients} plans={plans} setPlans={setPlans} />
            </div>
          )}
        </div>

        {/* Delete Account Modal — type-to-confirm */}
        {pendingDelete && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
            <div className="bg-zinc-900 border border-red-500/30 rounded-2xl p-6 w-full max-w-md shadow-2xl">
              <div className="text-2xl mb-3">⚠️</div>
              <h3 className="text-lg font-black text-white mb-1">{t('Delete this account permanently?')}</h3>
              <p className="text-sm text-zinc-400 mb-3">
                {t('You are about to permanently delete the account of')}{' '}
                <span className="text-white font-bold">{pendingDelete.name}</span>{' '}
                <span className="text-zinc-500">({pendingDelete.email})</span>.{' '}
                <span className="text-red-400 font-bold">{t('This cannot be undone.')}</span>
              </p>
              <ul className="text-xs text-zinc-400 space-y-1 mb-4 bg-red-500/5 border border-red-500/20 rounded-xl px-3 py-2.5">
                <li>🗑️ {t('Profile, subscription and settings')}</li>
                <li>🗑️ {t('Diet and training plans')}</li>
                <li>🗑️ {t('Check-ins, progress photos and step history')}</li>
                <li>🗑️ {t('Workout logs and live sessions')}</li>
                <li>🗑️ {t('Chat messages and push notifications')}</li>
              </ul>
              <div className="mb-5">
                <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                  {t('Type the name to confirm')}
                </label>
                <input
                  autoFocus
                  value={deleteConfirmText}
                  onChange={e => setDeleteConfirmText(e.target.value)}
                  placeholder={deleteConfirmTarget}
                  className="mt-1.5 w-full px-4 py-2.5 rounded-xl text-sm text-white placeholder-zinc-600 bg-zinc-950 border border-white/10 focus:outline-none focus:border-red-500/60 transition"
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => { setPendingDelete(null); setDeleteConfirmText(''); }}
                  disabled={deleting}
                  className="flex-1 py-2.5 rounded-xl border border-white/10 text-zinc-400 hover:text-white text-sm font-bold transition disabled:opacity-40"
                >
                  {t('Cancel')}
                </button>
                <button
                  onClick={confirmDeleteAccount}
                  disabled={!canConfirmDelete}
                  className="flex-1 py-2.5 rounded-xl bg-red-500 text-white font-black text-sm hover:bg-red-400 transition disabled:opacity-40 disabled:cursor-not-allowed shadow-[0_0_16px_rgba(239,68,68,0.25)]"
                >
                  {deleting ? t('Deleting...') : t('Delete Forever')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Client Health (At-Risk Radar)
// ═══════════════════════════════════════════════════════════════
function AdminClientHealthTab({ user }) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [noteFor, setNoteFor] = useState(null)

  async function load() {
    setLoading(true)
    try {
      const { data, error } = await supabase.rpc('get_client_health')
      if (error) throw error
      setRows(data || [])
    } catch (err) {
      console.error('Failed to load client health:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  function risksFor(r) {
    if (r.snoozed_until && new Date(r.snoozed_until) > new Date()) {
      return [{ level: 'snoozed', label: t('Snoozed') }]
    }
    const risks = []
    if (r.days_since_checkin != null && r.days_since_checkin >= 5) risks.push({ level: 'red', label: `${t('No check-in')} ${r.days_since_checkin}d` })
    else if (r.days_since_checkin != null && r.days_since_checkin >= 3) risks.push({ level: 'amber', label: `${t('Check-in gap')} ${r.days_since_checkin}d` })
    if (r.days_since_workout != null && r.days_since_workout >= 7) risks.push({ level: 'red', label: `${t('No workout')} ${r.days_since_workout}d` })
    else if (r.days_since_workout != null && r.days_since_workout >= 4) risks.push({ level: 'amber', label: `${t('No workout')} ${r.days_since_workout}d` })
    if ((r.workouts_this_week || 0) === 0) risks.push({ level: 'amber', label: t('No workouts this week') })
    if (r.subscription_end) {
      const days = Math.ceil((new Date(r.subscription_end) - new Date()) / 86400000)
      if (days < 0) risks.push({ level: 'red', label: t('Expired') })
      else if (days <= 7) risks.push({ level: 'amber', label: `${days}d ${t('left')}` })
    }
    if (r.days_since_signin != null && r.days_since_signin >= 7) risks.push({ level: 'amber', label: `${t('No sign-in')} ${r.days_since_signin}d` })
    if (r.avg_day_rating != null && (r.recent_checkins || 0) >= 3 && Number(r.avg_day_rating) < 1.8) {
      risks.push({ level: 'amber', label: t('Low mood') })
    }
    return risks
  }

  const scored = rows
    .map(r => {
      const risks = risksFor(r)
      const score = risks.reduce((a, x) => a + (x.level === 'red' ? 2 : x.level === 'amber' ? 1 : 0), 0)
      return { ...r, risks, score }
    })
    .sort((a, b) => b.score - a.score || String(a.name || '').localeCompare(String(b.name || '')))

  const atRiskCount = scored.filter(r => r.score > 0).length

  async function sendNudge(r) {
    try {
      await invokeSendPush({
        mode: 'manual',
        audience: 'client',
        clientId: r.client_id,
        title: `💪 ${t('Your coach is checking in')}`,
        body: t('Everything okay? Reply in the chat and keep the streak going!'),
        url: '/',
      })
      toast(t('Nudge sent!'), 'success')
    } catch (err) {
      console.error('Nudge failed:', err)
      toast(t('Could not send the nudge.'), 'error')
    }
  }

  async function snoozeClient(r) {
    const until = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
    await supabase.from('users').update({ snoozed_until: until }).eq('id', r.client_id)
    toast(t('Snoozed for 3 days'), 'info')
    load()
  }

  if (loading) return <LoadingView label={t('Checking client health…')} rows={4} />

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-white">🩺 {t('Client Health')}</h3>
          <p className="text-xs text-zinc-500 font-bold">
            {atRiskCount > 0
              ? `${atRiskCount} ${t('clients need attention')}`
              : t('Everyone is on track 🎉')}
          </p>
        </div>
        <Btn variant="outline" size="sm" onClick={load}>↻ {t('Refresh')}</Btn>
      </div>

      {scored.map(r => {
        const chip = (risk, i) => (
          <span
            key={i}
            className={`px-2 py-0.5 rounded-lg text-[9px] font-black border ${
              risk.level === 'red' ? 'bg-red-500/15 text-red-400 border-red-500/25'
                : risk.level === 'amber' ? 'bg-amber-500/15 text-amber-400 border-amber-500/25'
                : 'bg-white/5 text-zinc-400 border-white/10'
            }`}
          >
            {risk.label}
          </span>
        )
        return (
          <div key={r.client_id} className="bg-zinc-900 rounded-2xl border border-white/6 p-4">
            <div className="flex items-center gap-3">
              <AvatarCircle user={{ name: r.name, avatar_url: r.avatar_url }} size={40} />
              <div className="flex-1 min-w-0">
                <p className="font-black text-white text-sm truncate">{r.name}</p>
                <p className="text-[10px] text-zinc-500 font-bold truncate">
                  {r.email} · {t('Workouts')}: {r.workouts_this_week || 0}/{r.weekly_goal || 3} {t('this week')}
                </p>
              </div>
              {r.score > 0 ? (
                <div className="hidden sm:flex flex-wrap gap-1.5 justify-end max-w-[45%]">
                  {r.risks.map(chip)}
                </div>
              ) : (
                <span className="px-2 py-0.5 rounded-lg text-[9px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">✓ {t('Healthy')}</span>
              )}
            </div>
            <div className="sm:hidden flex flex-wrap gap-1.5 mt-2">{r.risks.map(chip)}</div>

            <div className="flex flex-wrap gap-1.5 mt-3">
              {r.whatsapp && (
                <Btn
                  variant="green"
                  size="sm"
                  onClick={() => {
                    const msg = encodeURIComponent(`Hi ${r.name}! 💪 Your coach checking in — everything okay?`)
                    window.open(`https://wa.me/${String(r.whatsapp).replace(/[^\d]/g, '')}?text=${msg}`, '_blank')
                  }}
                >
                  💬 WhatsApp
                </Btn>
              )}
              <Btn variant="outline" size="sm" onClick={() => sendNudge(r)}>🔔 {t('Push')}</Btn>
              <Btn variant="outline" size="sm" onClick={() => setNoteFor(r)}>📝 {t('Report note')}</Btn>
              <Btn variant="ghost" size="sm" onClick={() => snoozeClient(r)}>😴 {t('Snooze 3d')}</Btn>
            </div>
          </div>
        )
      })}

      {noteFor && (
        <CoachReportNoteModal target={noteFor} onClose={() => setNoteFor(null)} />
      )}
    </div>
  )
}

// Coach note on the client's latest weekly report
function CoachReportNoteModal({ target, onClose }) {
  const { t } = useTranslation()
  const { toast } = useToast()
  useEscape(onClose)
  const [weekEnd] = useState(getLatestWeekEnd)
  const [note, setNote] = useState('')
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const [reportRes, noteRes] = await Promise.all([
          supabase.rpc('build_weekly_report', { p_client_id: target.client_id, p_week_end: weekEnd }),
          supabase.from('weekly_reports').select('coach_note').eq('client_id', target.client_id).eq('week_end', weekEnd).maybeSingle(),
        ])
        if (!mounted) return
        if (!reportRes.error && reportRes.data) setSummary(reportRes.data)
        if (noteRes.data?.coach_note) setNote(noteRes.data.coach_note)
      } catch (err) {
        console.error('Failed to load report:', err)
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [target.client_id, weekEnd])

  async function save() {
    setSaving(true)
    const { error } = await supabase.from('weekly_reports').upsert({
      client_id: target.client_id,
      week_end: weekEnd,
      coach_note: note.trim() || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'client_id,week_end' })
    setSaving(false)
    if (error) {
      console.error('Failed to save report note:', error)
      toast(t('Could not save the note.'), 'error')
      return
    }
    toast(t('Note saved — it appears on the client report.'), 'success')
    onClose()
  }

  const workouts = summary?.workouts || {}
  const checkins = summary?.checkins || {}
  const weightChange = summary?.body?.weight_change

  return createPortal(
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-zinc-900 border border-white/10 rounded-2xl overflow-hidden animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/6">
          <div>
            <h3 className="font-black text-white">📝 {t('Report note')}</h3>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{target.name} · {weekEnd}</p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <LoadingView label={t('Loading report…')} rows={1} />
          ) : (
            <>
              {summary && (
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-white/3 border border-white/6 rounded-xl p-2.5 text-center">
                    <p className="text-sm font-black text-emerald-400">{workouts.done || 0}/{workouts.goal || 3}</p>
                    <p className="text-[9px] text-zinc-500 font-bold uppercase">{t('Workouts')}</p>
                  </div>
                  <div className="bg-white/3 border border-white/6 rounded-xl p-2.5 text-center">
                    <p className="text-sm font-black text-amber-400">{checkins.submitted || 0}/7</p>
                    <p className="text-[9px] text-zinc-500 font-bold uppercase">{t('Check-ins')}</p>
                  </div>
                  <div className="bg-white/3 border border-white/6 rounded-xl p-2.5 text-center">
                    <p className="text-sm font-black text-white">
                      {weightChange != null ? `${Number(weightChange) > 0 ? '+' : ''}${Number(Number(weightChange).toFixed(1))}` : '—'}
                    </p>
                    <p className="text-[9px] text-zinc-500 font-bold uppercase">{t('Weight (kg)')}</p>
                  </div>
                </div>
              )}
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={4}
                maxLength={500}
                placeholder={t('Write a short note for the client — it shows on their weekly report.')}
                className="w-full px-4 py-3 rounded-xl bg-black/50 border border-white/10 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-amber-400 resize-none"
              />
              <div className="flex gap-2">
                <Btn variant="dark" full onClick={onClose}>{t('Cancel')}</Btn>
                <Btn full onClick={save} disabled={saving}>
                  {saving ? t('Saving…') : t('Save note')}
                </Btn>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Payments (manual approval)
// ═══════════════════════════════════════════════════════════════
function AdminPaymentsTab({ user, clients }) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const [settings, setSettings] = useState(null)
  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [savingSettings, setSavingSettings] = useState(false)
  const [busyId, setBusyId] = useState(null)

  async function load() {
    setLoading(true)
    try {
      const [settingsRes, paymentsRes] = await Promise.all([
        supabase.from('system').select('data').eq('id', 'payment_settings').maybeSingle(),
        supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(50),
      ])
      setSettings(settingsRes.data?.data?.payment || { currency: 'EGP', tiers: [], instructions: '' })
      setPayments(paymentsRes.data || [])
    } catch (err) {
      console.error('Failed to load payments:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function saveSettings() {
    setSavingSettings(true)
    const { error } = await supabase.from('system').upsert({
      id: 'payment_settings',
      data: { payment: settings },
    }, { onConflict: 'id' })
    setSavingSettings(false)
    if (error) {
      console.error('Failed to save payment settings:', error)
      toast(t('Could not save settings.'), 'error')
      return
    }
    toast(t('Payment settings saved'), 'success')
  }

  async function approvePayment(p) {
    if (busyId) return
    setBusyId(p.id)
    try {
      const client = clients.find(c => c.id === p.client_id)
      const now = new Date()
      const currentEnd = client?.subscription_end ? new Date(client.subscription_end) : null
      const extendFrom = currentEnd && currentEnd > now ? currentEnd : now
      const end = new Date(extendFrom)
      end.setMonth(end.getMonth() + (p.months || 1))

      const { error } = await supabase.from('users').update({
        membership_tier: 'pro',
        subscription_end: end.toISOString(),
        ...(currentEnd && currentEnd > now ? {} : { subscription_start: now.toISOString() }),
      }).eq('id', p.client_id)
      if (error) throw error

      await supabase.from('payments').update({
        status: 'approved',
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      }).eq('id', p.id)

      try {
        await invokeSendPush({
          mode: 'manual',
          audience: 'client',
          clientId: p.client_id,
          title: `🎉 ${t('Payment approved')}`,
          body: `${t('Your subscription is active until')} ${end.toLocaleDateString()}.`,
          url: '/',
        })
      } catch (pushError) {
        console.warn('Approval push failed:', pushError)
      }

      toast(t('Subscription extended.'), 'success')
      await load()
    } catch (err) {
      console.error('Failed to approve payment:', err)
      toast(t('Could not approve the payment.'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function rejectPayment(p) {
    if (busyId) return
    setBusyId(p.id)
    const { error } = await supabase.from('payments').update({
      status: 'rejected',
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    }).eq('id', p.id)
    setBusyId(null)
    if (error) {
      console.error('Failed to reject payment:', error)
      toast(t('Could not reject the payment.'), 'error')
      return
    }
    toast(t('Payment rejected'), 'info')
    await load()
  }

  if (loading) return <LoadingView label={t('Loading payments…')} rows={3} />

  const pendingPayments = payments.filter(p => p.status === 'pending')

  return (
    <div className="space-y-5">
      {/* Pricing + instructions */}
      <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6 space-y-4">
        <div>
          <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">{t('Pricing')}</p>
          <h3 className="text-lg font-black text-white">{t('Payment settings')}</h3>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(settings?.tiers || []).map((tier, idx) => (
            <div key={tier.id} className="bg-white/3 border border-white/6 rounded-xl p-3">
              <p className="text-xs text-white font-black mb-1.5">{tier.label || tier.id}</p>
              <input
                type="number"
                min="0"
                value={tier.price ?? 0}
                onChange={e => setSettings(prev => {
                  const tiers = [...(prev.tiers || [])]
                  tiers[idx] = { ...tiers[idx], price: Number(e.target.value) || 0 }
                  return { ...prev, tiers }
                })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                placeholder="EGP"
              />
            </div>
          ))}
        </div>

        <div>
          <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-widest mb-1.5">
            {t('Payment details (InstaPay / transfer)')}
          </label>
          <textarea
            rows={3}
            value={settings?.instructions || ''}
            onChange={e => setSettings(prev => ({ ...prev, instructions: e.target.value }))}
            className="w-full px-4 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400 resize-none"
            placeholder={'InstaPay: your-id\nVodafone Cash: 01XXXXXXXXX'}
          />
        </div>

        <Btn onClick={saveSettings} disabled={savingSettings}>
          {savingSettings ? t('Saving…') : t('Save settings')}
        </Btn>
      </div>

      {/* Approval queue */}
      <div className="bg-zinc-900 rounded-2xl border border-white/6 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-white/4 flex items-center justify-between">
          <h3 className="font-black text-white">{t('Payment requests')}</h3>
          <Tag color={pendingPayments.length > 0 ? 'amber' : 'slate'}>
            {pendingPayments.length} {t('pending')}
          </Tag>
        </div>

        {payments.length === 0 ? (
          <EmptyState icon="💳" title={t('No payment requests yet')} subtitle={t('Client submissions will appear here for approval.')} />
        ) : (
          <div className="divide-y divide-white/5">
            {payments.map(p => {
              const client = clients.find(c => c.id === p.client_id)
              return (
                <div key={p.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                  <AvatarCircle user={{ name: client?.name, avatar_url: client?.avatar_url }} size={36} />
                  <div className="flex-1 min-w-[140px]">
                    <p className="text-white text-sm font-bold">{client?.name || p.client_id}</p>
                    <p className="text-[10px] text-zinc-500 font-bold">
                      {p.tier} · {p.months} {t('month(s)')}
                      {p.amount_egp ? ` · ${p.amount_egp} EGP` : ''}
                      {' · '}
                      {new Date(p.created_at).toLocaleDateString()}
                    </p>
                    {p.note && <p className="text-[10px] text-zinc-400 mt-0.5 italic">"{p.note}"</p>}
                  </div>

                  {p.proof_url && (
                    <a href={p.proof_url} target="_blank" rel="noopener noreferrer" className="block">
                      <img src={p.proof_url} alt="proof" className="w-12 h-12 rounded-lg object-cover border border-white/10 hover:border-amber-400/60 transition" />
                    </a>
                  )}

                  {p.status === 'pending' ? (
                    <div className="flex gap-1.5">
                      <Btn variant="green" size="sm" onClick={() => approvePayment(p)} disabled={busyId === p.id}>
                        ✓ {t('Approve')}
                      </Btn>
                      <Btn variant="danger" size="sm" onClick={() => rejectPayment(p)} disabled={busyId === p.id}>
                        ✕
                      </Btn>
                    </div>
                  ) : (
                    <Tag color={p.status === 'approved' ? 'green' : 'red'}>
                      {p.status === 'approved' ? t('Approved') : t('Rejected')}
                    </Tag>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

function AdminProfileTab({ user, onUpdateUser }) {
  const { lang, changeLanguage, t } = useTranslation();
  const [name, setName] = useState(user.name || '');
  const [avatar, setAvatar] = useState(user.avatar_url || '');
  const [selectedLang, setSelectedLang] = useState(lang);
  const [saving, setSaving] = useState(false);
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [passwords, setPasswords] = useState({ old: '', new: '', confirm: '' });
  const [passErr, setPassErr] = useState('');
  const [passSuccess, setPassSuccess] = useState(false);
  const [updatingPass, setUpdatingPass] = useState(false);

  async function handleSave() {
    setSaving(true);
    await onUpdateUser(user.id, { name, avatar_url: avatar });
    changeLanguage(selectedLang);
    setSaving(false);
  }

  async function handlePasswordUpdate() {
    if (!passwords.old || !passwords.new || !passwords.confirm) {
      setPassErr("All fields are required");
      return;
    }
    if (passwords.new !== passwords.confirm) {
      setPassErr("New passwords do not match");
      return;
    }
    if (passwords.new.length < 6) {
      setPassErr("Password must be at least 6 characters");
      return;
    }

    setUpdatingPass(true);
    setPassErr('');
    setPassSuccess(false);

    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: passwords.old,
      });
      if (authErr) throw new Error("Incorrect current password");

      const { error: updateErr } = await supabase.auth.updateUser({ password: passwords.new });
      if (updateErr) throw updateErr;

      setPassSuccess(true);
      setPasswords({ old: '', new: '', confirm: '' });
      setTimeout(() => setShowPasswordChange(false), 2000);
    } catch (err) {
      setPassErr(err.message || "Failed to update password");
    } finally {
      setUpdatingPass(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto space-y-6 animate-fade-in mt-10">
      <div>
        <h2 className="text-2xl font-black text-white">{t("Coach Profile")}</h2>
      </div>

      <div className="bg-zinc-900 border border-white/5 rounded-2xl p-6 space-y-5">
        <Field label={t("Name")} value={name} onChange={setName} />
        <Field label={t("Avatar URL")} value={avatar} onChange={setAvatar} />
        
        <div>
          <label className="block text-xs font-bold text-zinc-500 uppercase tracking-widest mb-2">
            {t("Language")}
          </label>
          <div className="flex bg-black/40 p-1 rounded-xl">
            <button 
              onClick={() => setSelectedLang('en')}
              className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${selectedLang === 'en' ? t('bg-amber-500 text-slate-900') : t('text-zinc-400 hover:text-white')}`}
            >
              {t("English")}
            </button>
            <button 
              onClick={() => setSelectedLang('ar')}
              className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${selectedLang === 'ar' ? t('bg-amber-500 text-slate-900') : t('text-zinc-400 hover:text-white')}`}
            >
              {t("Arabic")}
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-white/5">
          {!showPasswordChange ? (
            <button
              onClick={() => setShowPasswordChange(true)}
              className="px-2 py-1 text-xs font-bold text-zinc-500 hover:text-amber-400 transition"
            >
              {t("Change Password")}
            </button>
          ) : (
            <div className="bg-black/20 border border-white/5 rounded-xl p-4 space-y-3 animate-fade-in">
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
                <Btn size="sm" variant="dark" onClick={() => setShowPasswordChange(false)}>
                  {t("Cancel")}
                </Btn>
                <Btn 
                  size="sm" 
                  onClick={handlePasswordUpdate} 
                  disabled={updatingPass || passSuccess}
                >
                  {updatingPass ? t("Updating…") : t("Update Password")}
                </Btn>
              </div>
            </div>
          )}
        </div>

        <div className="pt-4 flex justify-end border-t border-white/5">
          <Btn onClick={handleSave} disabled={saving}>
            {saving ? "..." : t("Save Changes")}
          </Btn>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Template Library Tab
// ═══════════════════════════════════════════════════════════════
export function TemplateLibraryTab({ plans, setPlans, clients = [] }) {
  const { t } = useTranslation();
  const [subTab, setSubTab] = useState('training');
  const [trainingMode, setTrainingMode] = useState('full_splits');
  const [dietMode, setDietMode] = useState('whole_day');
  const [editingSplit, setEditingSplit] = useState(null);
  const [editedBlocks, setEditedBlocks] = useState([]);
  const [editedCycleLength, setEditedCycleLength] = useState(7);
  const [showPushModal, setShowPushModal] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [isPushing, setIsPushing] = useState(false);

  const systemId = 'system_templates_001';
  const systemPlan = plans.find(p => p.id === systemId);
  const fullSplits = Array.isArray(systemPlan?.training?.full_splits) ? systemPlan.training.full_splits : [];

  function getLinkedClients(splitId) {
    return clients.filter(c => {
      const plan = plans.find(p => p.id === c.id);
      return plan?.active_split_id === splitId;
    });
  }

  async function deleteFullSplit(splitId) {
    if (!window.confirm('Delete this Full Split?')) return;
    const newSplits = fullSplits.filter(s => s.id !== splitId);
    const currentTraining = systemPlan?.training || {};
    const nextTraining = { ...currentTraining, full_splits: newSplits };
    setPlans(prev => prev.map(p => p.id === systemId ? { ...p, training: nextTraining } : p));
    await supabase.from('system').upsert({ id: 'training_library', data: { training: nextTraining } }, { onConflict: 'id' });
  }

  function startEditing(split) {
    setEditingSplit(split);
    setEditedBlocks(JSON.parse(JSON.stringify(split.blocks)));
    setEditedCycleLength(split.cycleLength || 7);
  }

  async function pushSplitChanges() {
    if (!editingSplit) return;
    if (!pushMessage.trim()) { alert('Please write a message for your clients.'); return; }
    setIsPushing(true);
    try {
      const updatedSplit = { ...editingSplit, blocks: editedBlocks, cycleLength: editedCycleLength };
      const newLibSplits = fullSplits.map(s => s.id === editingSplit.id ? updatedSplit : s);
      const nextTraining = { ...(systemPlan?.training || {}), full_splits: newLibSplits };
      await supabase.from('system').upsert({ id: 'training_library', data: { training: nextTraining } }, { onConflict: 'id' });
      setPlans(prev => prev.map(p => p.id === systemId ? { ...p, training: nextTraining } : p));

      const linkedClients = getLinkedClients(editingSplit.id);
      const targetIds = linkedClients.map(c => c.id);

      for (const client of linkedClients) {
        const clientPlan = plans.find(p => p.id === client.id);
        const existingTraining = Array.isArray(clientPlan?.training) ? clientPlan.training : [];
        const newBlocks = JSON.parse(JSON.stringify(editedBlocks));

        newBlocks.forEach(newBlock => {
          const existingBlock = existingTraining.find(b => b.dayOfWeek === newBlock.dayOfWeek && b.isBlock);
          if (!existingBlock) return;
          newBlock.days = (newBlock.days || []).map(newSession => {
            const existingSession = (existingBlock.days || []).find(s => s.sessionType === newSession.sessionType);
            if (!existingSession) return newSession;
            const individualExercises = (existingSession.exercises || []).filter(ex => ex.isIndividual);
            return { ...newSession, exercises: [...(newSession.exercises || []), ...individualExercises] };
          });
          const masterTypes = newBlock.days.map(s => s.sessionType);
          const extraSessions = (existingBlock.days || []).filter(s =>
            !masterTypes.includes(s.sessionType) && s.exercises?.some(ex => ex.isIndividual)
          );
          newBlock.days = [...newBlock.days, ...extraSessions];
        });

        await saveTraining(client.id, newBlocks, editingSplit.id);
        setPlans(prev => prev.map(p => p.id === client.id ? { ...p, training: newBlocks } : p));
      }

      const noticeId = `notice_${Math.random().toString(36).substring(2, 9)}`;
      const { data: noticeRow } = await supabase.from('system').select('data').eq('id', 'training_notices').maybeSingle();
      const existingNotices = noticeRow?.data?.notices || [];
      await supabase.from('system').upsert(
        { id: 'training_notices', data: { notices: [...existingNotices, { id: noticeId, split_id: editingSplit.id, split_name: editingSplit.name, message: pushMessage, timestamp: new Date().toISOString(), target_client_ids: targetIds }] } },
        { onConflict: 'id' }
      );

      alert(`✅ Changes pushed to ${linkedClients.length} client${linkedClients.length !== 1 ? 's' : ''}!`);
      setShowPushModal(false);
      setPushMessage('');
      setEditingSplit(null);
    } catch (err) {
      console.error(err);
      alert('Failed to push changes.');
    }
    setIsPushing(false);
  }

  // ─── Edit Mode ───────────────────────────────────────────────
  if (editingSplit) {
    const linkedCount = getLinkedClients(editingSplit.id).length;
    return (
      <div className="animate-fade-in">
        {/* Sticky Edit Header */}
        <div className="sticky top-0 z-30 bg-zinc-900/95 backdrop-blur border-b border-white/8 px-4 sm:px-6 py-4 -mx-4 sm:-mx-6 mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <button onClick={() => setEditingSplit(null)} className="flex items-center gap-2 text-zinc-400 hover:text-white transition text-sm font-bold flex-shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
              {t('Cancel')}
            </button>
            <div className="w-px h-6 bg-white/10" />
            <div>
              <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold">Editing Blueprint</p>
              <h3 className="text-lg font-black text-white">{editingSplit.name}</h3>
            </div>
          </div>
          <button
            onClick={() => setShowPushModal(true)}
            className="flex items-center gap-2 px-5 py-2.5 bg-amber-500 text-slate-900 rounded-xl font-black text-sm hover:bg-amber-400 transition shadow-[0_0_20px_rgba(245,158,11,0.3)]"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 10l7-7m0 0l7 7m-7-7v18" /></svg>
            {t('Push to')} {linkedCount} {linkedCount === 1 ? t('client') : t('clients')}
          </button>
        </div>

        <AdminTrainingTab
          clientId={editingSplit.id}
          clientName={editingSplit.name}
          plans={[{ id: editingSplit.id, training: editedBlocks }]}
          setPlans={(updater) => {
            const next = typeof updater === 'function'
              ? updater([{ id: editingSplit.id, training: editedBlocks }])
              : updater;
            const updated = (Array.isArray(next) ? next : []).find(p => p.id === editingSplit.id);
            if (updated) setEditedBlocks(Array.isArray(updated.training) ? updated.training : editedBlocks);
          }}
          isTemplateView={false}
        />

        {showPushModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
            <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-md shadow-2xl">
              <h3 className="text-xl font-black text-white mb-1">{t('Push Changes')}</h3>
              <p className="text-sm text-zinc-400 mb-5">
                {t('Updating')} <span className="text-amber-400 font-bold">{linkedCount} {linkedCount === 1 ? t('client') : t('clients')}</span>. {t('Their individual exercises will be preserved.')}
              </p>
              <div className="mb-5">
                <label className="text-xs text-zinc-400 uppercase tracking-wider font-bold block mb-2">{t("What's changed?")}</label>
                <textarea
                  className="w-full bg-black/50 border border-white/10 rounded-xl p-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-amber-500/50 resize-none"
                  rows={3}
                  placeholder={t('e.g. "Added leg press to Week 2, adjusted RIR targets"')}
                  value={pushMessage}
                  onChange={e => setPushMessage(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowPushModal(false)} className="flex-1 py-2.5 rounded-xl border border-white/10 text-zinc-400 hover:text-white text-sm font-bold transition">
                  {t('Cancel')}
                </button>
                <button
                  onClick={pushSplitChanges}
                  disabled={isPushing || !pushMessage.trim()}
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 text-slate-900 font-black text-sm hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-[0_0_16px_rgba(245,158,11,0.2)]"
                >
                  {isPushing ? t('Pushing…') : `${t('Push to')} ${linkedCount} ${linkedCount === 1 ? t('client') : t('clients')}`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
          <div className="flex p-1.5 bg-zinc-950/80 border border-white/5 rounded-2xl mb-8 shadow-inner w-full md:w-[450px]">
        <button
          onClick={() => setSubTab('training')}
          className={`flex-1 py-2.5 rounded-xl text-sm font-black transition-all tracking-wide border ${
            subTab === 'training' 
              ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30 shadow-[0_0_20px_rgba(6,182,212,0.15)]' 
              : 'border-transparent text-zinc-500 hover:text-white hover:bg-white/5'
          }`}
        >
          {t("💪 Training Templates")}
        </button>
        <button
          onClick={() => setSubTab('diet')}
          className={`flex-1 py-2.5 rounded-xl text-sm font-black transition-all tracking-wide border ${
            subTab === 'diet' 
              ? 'bg-pink-500/10 text-pink-400 border-pink-500/30 shadow-[0_0_20px_rgba(236,72,153,0.15)]' 
              : 'border-transparent text-zinc-500 hover:text-white hover:bg-white/5'
          }`}
        >
          {t("🥗 Diet Templates")}
        </button>
      </div>

      {subTab === 'training' && (
        <div>
          <div className="flex p-1.5 bg-zinc-900/80 border border-white/5 rounded-2xl mb-8 shadow-inner w-full">
            <button
              onClick={() => setTrainingMode('full_splits')}
              className={`flex-1 py-2.5 rounded-xl text-xs md:text-sm font-black transition-all ${
                trainingMode === 'full_splits' ? 'bg-amber-500 text-slate-900 shadow-[0_4px_15px_rgba(245,158,11,0.2)]' : 'text-zinc-500 hover:text-white hover:bg-white/5'
              }`}
            >
              {t("Full Splits")}
            </button>
            <button
              onClick={() => setTrainingMode('whole_day')}
              className={`flex-1 py-2.5 rounded-xl text-xs md:text-sm font-black transition-all ${
                trainingMode === 'whole_day' ? 'bg-amber-500 text-slate-900 shadow-[0_4px_15px_rgba(245,158,11,0.2)]' : 'text-zinc-500 hover:text-white hover:bg-white/5'
              }`}
            >
              {t("Day")}
            </button>
            <button
              onClick={() => setTrainingMode('building_blocks')}
              className={`flex-1 py-2.5 rounded-xl text-xs md:text-sm font-black transition-all ${
                trainingMode === 'building_blocks' ? 'bg-amber-500 text-slate-900 shadow-[0_4px_15px_rgba(245,158,11,0.2)]' : 'text-zinc-500 hover:text-white hover:bg-white/5'
              }`}
            >
              {t("Building Blocks")}
            </button>
          </div>
          {trainingMode === 'full_splits' ? (
            <div className="mt-2 space-y-3 animate-fade-in">
              {fullSplits.length === 0 ? (
                <div className="text-zinc-500 py-12 text-center border border-dashed border-white/8 rounded-2xl">
                  <p className="text-2xl mb-2">📋</p>
                  <p className="font-bold">{t('No Full Splits yet')}</p>
                  <p className="text-xs mt-1 opacity-70">{t('Build a client plan and click "Save Split" to create one.')}</p>
                </div>
              ) : (
                fullSplits.map(split => {
                  const linked = getLinkedClients(split.id);
                  const activeDays = split.blocks?.filter(b => b.isBlock && b.days?.length > 0)?.length || 0;
                  return (
                    <div key={split.id} className="group flex items-center gap-5 p-5 bg-black/30 border border-white/8 rounded-2xl hover:border-white/15 transition-all">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-1">
                          <h4 className="font-black text-white text-base">{split.name}</h4>
                          <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-500 border border-amber-500/20">
                            {split.cycleLength || 7}-Day
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500">{activeDays} active training days</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {linked.length === 0 ? (
                          <span className="text-xs text-zinc-600 italic">{t('No clients assigned')}</span>
                        ) : (
                          <div className="flex items-center">
                            <div className="flex -space-x-2">
                              {linked.slice(0, 5).map(c => (
                                <div key={c.id} title={c.name} className="w-8 h-8 rounded-full border-2 border-zinc-900 flex items-center justify-center text-xs font-black overflow-hidden bg-zinc-800 text-amber-400 flex-shrink-0">
                                  {c.avatar_url
                                    ? <img src={c.avatar_url} alt={c.name} className="w-full h-full object-cover" />
                                    : (c.name || '?').split(' ').map(p => p[0]).join('').substring(0, 2).toUpperCase()
                                  }
                                </div>
                              ))}
                            </div>
                            {linked.length > 5 && <span className="ml-2 text-xs text-zinc-400 font-bold">+{linked.length - 5}</span>}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          onClick={() => startEditing(split)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 text-cyan-400 bg-cyan-500/5 hover:bg-cyan-500/15 text-xs font-black transition"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                          {t('Edit')}
                        </button>
                        <button onClick={() => deleteFullSplit(split.id)} className="p-1.5 text-zinc-600 hover:text-red-500 transition rounded-lg hover:bg-red-500/10 opacity-100 sm:opacity-0 sm:group-hover:opacity-100" title={t('Delete')}>
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <AdminTrainingTab 
              clientId={systemId}
              clientName={trainingMode === 'whole_day' ? t('Training Whole-Day Library') : t('Training Building Blocks')}
              plans={plans}
              setPlans={setPlans}
              isTemplateView={true}
              templateMode={trainingMode}
            />
          )}
        </div>
      )}



      {subTab === 'diet' && (
        <div>
          <div className="flex p-1.5 bg-zinc-900/80 border border-white/5 rounded-2xl mb-8 shadow-inner w-full md:w-2/3">
            <button
              onClick={() => setDietMode('whole_day')}
              className={`flex-1 py-2.5 rounded-xl text-xs md:text-sm font-black transition-all ${
                dietMode === 'whole_day' ? 'bg-amber-500 text-slate-900 shadow-[0_4px_15px_rgba(245,158,11,0.2)]' : 'text-zinc-500 hover:text-white hover:bg-white/5'
              }`}
            >
              {t("Day")}
            </button>
            <button
              onClick={() => setDietMode('building_blocks')}
              className={`flex-1 py-2.5 rounded-xl text-xs md:text-sm font-black transition-all ${
                dietMode === 'building_blocks' ? 'bg-amber-500 text-slate-900 shadow-[0_4px_15px_rgba(245,158,11,0.2)]' : 'text-zinc-500 hover:text-white hover:bg-white/5'
              }`}
            >
              {t("Building Blocks")}
            </button>
          </div>
          <AdminDietTab 
            clientId={systemId}
            clientName={dietMode === 'whole_day' ? t('Diet Whole-Day Library') : t('Diet Building Blocks')}
            plans={plans}
            setPlans={setPlans}
            isTemplateView={true}
            templateMode={dietMode}
          />
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Inbox & Broadcasts Tab
// ═══════════════════════════════════════════════════════════════
export function AdminInboxTab({ user, clients }) {
  const { t } = useTranslation();
  const [activeChat, setActiveChat] = useState(null) // clientId or 'broadcast'
  const [threads, setThreads] = useState({}) // { clientId: { history: [...], lastUpdated } }
  const [msgText, setMsgText] = useState('')
  const [broadcastText, setBroadcastText] = useState('')
  const [broadcasts, setBroadcasts] = useState([])
  const [deletingBroadcastId, setDeletingBroadcastId] = useState(null)
  const [subView, setSubView] = useState('chats') // 'chats' | 'broadcast'
  const chatEndRef = useRef(null)

  // Listen to all client message threads
  useEffect(() => {
    const fetchMsgs = async () => {
      const { data } = await supabase.from('messages').select("*")
      if (data) {
        const t = {}
        data.forEach(d => t[d.client_id] = { history: d.history, lastUpdated: d.last_updated })
        setThreads(t)
      }
    }
    fetchMsgs()

    const sub = supabase.channel('messages').on('postgres_changes', { event: t('*'), schema: t('public'), table: t('messages') }, payload => {
      if (payload.new) {
        setThreads(prev => ({ ...prev, [payload.new.client_id]: { history: payload.new.history, lastUpdated: payload.new.last_updated } }))
      }
    }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [])

  // Listen to broadcasts
  useEffect(() => {
    const fetchBc = async () => {
      const { data } = await supabase.from('system').select("data").eq('id', 'broadcasts').maybeSingle()
      if (data?.data?.messages) setBroadcasts(data.data.messages)
    }
    fetchBc()

    const sub = supabase.channel('system_bc').on('postgres_changes', { event: t('*'), schema: t('public'), table: t('system'), filter: t('id=eq.broadcasts') }, payload => {
      if (payload.new?.data?.messages) {
        setBroadcasts(payload.new.data.messages)
      }
    }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [])

  // Scroll to bottom when chat changes
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: t('smooth') })
  }, [activeChat, threads])

  async function sendMessage() {
    if (!msgText.trim() || !activeChat || activeChat === 'broadcast') return
    const existing = threads[activeChat] || { history: [] }
    const newMsg = {
      senderId: user.id || 'coach',
      senderName: user.name || 'Coach',
      text: msgText.trim(),
      timestamp: new Date().toISOString()
    }
    
    // Check if the record exists first to upsert or update
    const { data: existingMsgData } = await supabase.from('messages').select("id").eq('client_id', activeChat).maybeSingle()
    
    if (existingMsgData) {
      await supabase.from('messages').update({
        history: [...(existing.history || []), newMsg],
        last_updated: new Date().toISOString()
      }).eq('client_id', activeChat)
    } else {
      await supabase.from('messages').insert({
        client_id: activeChat,
        history: [newMsg],
        last_updated: new Date().toISOString()
      })
    }
    setMsgText("")

    // Notify the client's devices — fire and forget
    try {
      await invokeSendPush({
        mode: 'manual',
        audience: 'client',
        clientId: activeChat,
        title: `💬 ${t('New message from your coach')}`,
        body: newMsg.text.length > 120 ? `${newMsg.text.slice(0, 117)}...` : newMsg.text,
        url: '/',
      })
    } catch (pushError) {
      console.warn('Unable to push chat notification:', pushError)
    }
  }

  async function sendBroadcast() {
    if (!broadcastText.trim()) return
    const newMsg = {
      id: t('bc_') + Math.random().toString(36).substring(2, 9),
      text: broadcastText.trim(),
      date: new Date().toISOString(),
      target: t('all'),
      senderName: user.name || 'Coach'
    }
    const updated = [...broadcasts, newMsg]
    await supabase.from('system').update({ data: { messages: updated } }).eq('id', 'broadcasts')
    setBroadcastText("")
  }

  async function deleteBroadcast(broadcastId) {
    if (!broadcastId || deletingBroadcastId) return
    if (!window.confirm(t('Delete this broadcast?'))) return

    const previousBroadcasts = broadcasts
    const updated = broadcasts.filter(b => b.id !== broadcastId)
    setDeletingBroadcastId(broadcastId)
    setBroadcasts(updated)

    const { error } = await supabase
      .from('system')
      .update({ data: { messages: updated } })
      .eq('id', 'broadcasts')

    setDeletingBroadcastId(null)

    if (error) {
      setBroadcasts(previousBroadcasts)
      alert(t('Failed to delete broadcast. Please try again.'))
    }
  }

  // Sort clients by most recent message
  const sortedClients = [...clients].sort((a, b) => {
    const aTime = threads[a.id]?.lastUpdated || ''
    const bTime = threads[b.id]?.lastUpdated || ''
    return bTime.localeCompare(aTime)
  })

  const getLastMsg = (cId) => {
    const t = threads[cId]
    if (!t?.history?.length) return null
    return t.history[t.history.length - 1]
  }

  const formatTime = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    const now = new Date()
    const diffDays = Math.floor((now - d) / (1000 * 60 * 60 * 24))
    if (diffDays === 0) return d.toLocaleTimeString([], { hour: t('2-digit'), minute: t('2-digit') })
    if (diffDays === 1) return 'Yesterday'
    return d.toLocaleDateString([], { month: t('short'), day: t('numeric') })
  }

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-150px)] rounded-2xl overflow-hidden border border-white/6 bg-zinc-900 border-b-none lg:border-b">
      {/* Left Sidebar — Client List */}
      <div className={`${activeChat ? t('hidden lg:flex') : t('flex')} w-full lg:w-80 flex-shrink-0 border-r border-white/6 flex-col bg-white/3`}>
        {/* Sub-navigation */}
        <div className="p-3 border-b border-white/6 flex gap-2">
          <button
            onClick={() => setSubView('chats')}
            className={`flex-1 py-2 rounded-xl text-xs font-black transition-all ${subView === 'chats' ? t('bg-slate-900 text-white shadow') : t('bg-zinc-900 text-zinc-400 hover:bg-white/5 border border-white/6')}`}
          >
            {t("💬 Direct Chats")}
          </button>
          <button
            onClick={() => { setSubView('broadcast'); setActiveChat("broadcast") }}
            className={`flex-1 py-2 rounded-xl text-xs font-black transition-all ${subView === 'broadcast' ? t('bg-amber-500/100 text-white shadow') : t('bg-zinc-900 text-zinc-400 hover:bg-white/5 border border-white/6')}`}
          >
            {t("📢 Broadcasts")}
          </button>
        </div>

        {/* Client list */}
        {subView === 'chats' && (
          <div className="flex-1 overflow-y-auto">
            {sortedClients.length === 0 && (
              <div className="text-center py-10 text-zinc-500 text-sm">{t("No clients yet")}</div>
            )}
            {sortedClients.map(c => {
              const lastMsg = getLastMsg(c.id)
              const isActive = activeChat === c.id
              return (
                <button
                  key={c.id}
                  onClick={() => { setActiveChat(c.id); setSubView('chats') }}
                  className={`w-full text-left px-4 py-3.5 border-b border-white/4 transition-all flex items-center gap-3 ${isActive ? t('bg-zinc-900 border-l-4 border-l-amber-500') : t('hover:bg-zinc-900')}`}
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-xs font-black flex-shrink-0"
                    style={{ background: isActive ? S.amber : S.dark, color: isActive ? S.dark : S.amber }}
                  >
                    {c.avatar}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <p className={`text-sm font-black truncate ${isActive ? t('text-white') : t('text-zinc-300')}`}>{c.name}</p>
                      {lastMsg && (
                        <span className="text-[10px] text-zinc-500 flex-shrink-0 ml-2">{formatTime(lastMsg.timestamp)}</span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 truncate">
                      {lastMsg
                        ? `${lastMsg.senderId === (user.id || 'coach') ? t('You: t(') : t(')')}${lastMsg.text}`
                        : t('No messages yet')}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {/* Broadcast History */}
        {subView === 'broadcast' && (
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold px-1 mb-2">{t("Broadcast History")}</p>
            {broadcasts.length === 0 && (
              <div className="text-center py-8 text-zinc-500 text-sm">{t("No broadcasts sent yet")}</div>
            )}
            {[...broadcasts].reverse().map(b => (
              <div key={b.id} className="bg-zinc-900 rounded-xl border border-white/6 p-3">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-zinc-100 font-semibold break-words">{b.text}</p>
                    <p className="text-[10px] text-zinc-500 mt-1 font-bold">{formatTime(b.date)} · To all clients</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteBroadcast(b.id)}
                    disabled={deletingBroadcastId === b.id}
                    className="w-8 h-8 flex-shrink-0 rounded-lg flex items-center justify-center text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    title={t('Delete broadcast')}
                    aria-label={t('Delete broadcast')}
                  >
                    {deletingBroadcastId === b.id ? '...' : '✕'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Panel — Chat Window or Broadcast Composer */}
      <div className={`${!activeChat ? t('hidden lg:flex') : t('flex')} flex-1 flex-col h-full overflow-hidden mb-16 lg:mb-0`}>
        {/* No chat selected */}
        {!activeChat && (
          <div className="flex-1 flex items-center justify-center text-zinc-600">
            <div className="text-center">
              <p className="text-6xl mb-4">💬</p>
              <p className="font-black text-xl text-zinc-500">{t("Select a conversation")}</p>
              <p className="text-sm text-zinc-500 mt-1">{t("Choose a client from the left to start chatting")}</p>
            </div>
          </div>
        )}

        {/* Broadcast Composer */}
        {activeChat === 'broadcast' && (
          <div className="flex-1 flex flex-col">
            <div className="px-6 py-4 border-b border-white/6 bg-amber-500/10 flex items-center gap-3">
              <span className="text-2xl">📢</span>
              <div>
                <p className="font-black text-white">{t("Global Broadcast")}</p>
                <p className="text-xs text-zinc-400">Send an announcement to all {clients.length} clients</p>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-lg mx-auto">
                <label className="text-xs font-black text-zinc-500 uppercase tracking-widest block mb-2">{t("Announcement Message")}</label>
                <textarea
                  value={broadcastText}
                  onChange={e => setBroadcastText(e.target.value)}
                  className="w-full h-40 border-2 border-white/6 rounded-xl p-4 text-sm font-semibold text-zinc-100 focus:outline-none focus:border-amber-400 resize-none transition"
                  placeholder="Hey team, remember to submit your check-ins by Friday! 💪"
                />
                <div className="mt-4 flex items-center justify-between">
                  <p className="text-xs text-zinc-500">{t("This will appear as a banner in every client's portal")}</p>
                  <button
                    onClick={sendBroadcast}
                    disabled={!broadcastText.trim()}
                    className="px-6 py-2.5 rounded-xl text-sm font-black transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: S.amber, color: S.dark }}
                  >
                    {t("📢 Send Broadcast")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Direct Chat Window */}
        {activeChat && activeChat !== 'broadcast' && (() => {
          const client = clients.find(c => c.id === activeChat)
          const thread = threads[activeChat] || { history: [] }
          const history = thread.history || []
          
          return (
            <>
              {/* Chat Header */}
              <div className="px-6 py-4 border-b border-white/6 flex items-center gap-3 bg-zinc-900 flex-shrink-0">
                <button 
                  onClick={() => setActiveChat(null)}
                  className="lg:hidden w-8 h-8 flex items-center justify-center rounded-full bg-white/5 text-zinc-400 mr-1"
                >
                  ←
                </button>
                <AvatarCircle user={client} size={36} />
                <div>
                  <p className="font-black text-white">{client?.name || 'Client'}</p>
                  <p className="text-xs text-zinc-500">{client?.email || ''}</p>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ background: t('#0D0D0F') }}>
                {history.length === 0 && (
                  <div className="text-center py-16 text-zinc-500">
                    <p className="text-4xl mb-3">💬</p>
                    <p className="font-bold text-sm">{t("No messages yet")}</p>
                    <p className="text-xs mt-1">Start the conversation with {client?.name}</p>
                  </div>
                )}
                {history.map((msg, i) => {
                  const isCoach = msg.senderId === (user.id || 'coach')
                  return (
                    <div key={i} className={`flex ${isCoach ? t('justify-end') : t('justify-start')}`}>
                      <div
                        className={`max-w-[75%] rounded-2xl px-4 py-3 shadow-sm ${isCoach
                          ? 'rounded-br-md'
                          : t('rounded-bl-md')
                        }`}
                        style={{
                          background: isCoach ? S.amber : t('rgba(255,255,255,0.06)'),
                          color: isCoach ? S.dark : t('#FAFAFA'),
                          border: isCoach ? t('none') : t('1px solid rgba(255,255,255,0.08)')
                        }}
                      >
                        <p className="text-sm font-semibold whitespace-pre-wrap">{msg.text}</p>
                        <p className={`text-[10px] mt-1.5 ${isCoach ? t('text-amber-800') : t('text-zinc-500')}`}>
                          {formatTime(msg.timestamp)}
                        </p>
                      </div>
                    </div>
                  )
                })}
                <div ref={chatEndRef} />
              </div>

              {/* Message Input */}
              <div className="px-4 py-3 border-t border-white/6 bg-zinc-900 flex items-center gap-3 flex-shrink-0">
                <input
                  type="text"
                  value={msgText}
                  onChange={e => setMsgText(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && sendMessage()}
                  className="flex-1 px-4 py-3 rounded-xl border border-white/10 bg-black/50 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 placeholder-zinc-400 transition"
                  placeholder="Type a message..."
                />
                <button
                  onClick={sendMessage}
                  disabled={!msgText.trim()}
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-white font-black transition-all disabled:opacity-40"
                  style={{ background: S.dark }}
                >
                  ➤
                </button>
              </div>
            </>
          )
        })()}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Photo Progression Tab
// ═══════════════════════════════════════════════════════════════
export function AdminPhotoProgressionTab({ clients }) {
  const { t } = useTranslation();
  const [checkins, setCheckins] = useState({}) // { clientId: { entries: [...] } }
  const [loading, setLoading] = useState(true)
  const [expandedImg, setExpandedImg] = useState(null)

  useEffect(() => {
    const fetchCheckins = async () => {
      try {
        const { data } = await supabase.from('checkins').select("*")
        const t = {}
        if (data) {
          data.forEach(d => t[d.id] = { entries: d.entries })
        }
        setCheckins(t)
      } catch (err) {
        console.error('Error fetching checkins:', err)
      }
      setLoading(false)
    }
    fetchCheckins()
  }, [])

  const formatDate = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + 
      ' at ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  // Build list of clients who have check-ins
  const clientsWithCheckins = clients.filter(c => checkins[c.id]?.entries?.length > 0)
  const clientsWithoutCheckins = clients.filter(c => !checkins[c.id]?.entries?.length)

  if (loading) {
    return (
      <div className="text-center py-20 text-zinc-500">
        <p className="text-4xl mb-4 animate-pulse-soft">📸</p>
        <p className="font-bold">{t("Loading photo submissions...")}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5">
          <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest mb-1">{t("Submitted")}</p>
          <p className="text-3xl font-black" style={{ color: S.amber }}>{clientsWithCheckins.length}</p>
        </div>
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5">
          <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest mb-1">{t("Pending")}</p>
          <p className="text-3xl font-black text-zinc-500">{clientsWithoutCheckins.length}</p>
        </div>
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5">
          <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest mb-1">{t("Total Photos")}</p>
          <p className="text-3xl font-black text-white">
            {Object.values(checkins).reduce((acc, c) => acc + (c.entries?.length || 0) * 3, 0)}
          </p>
        </div>
      </div>

      {/* No submissions */}
      {clientsWithCheckins.length === 0 && (
        <div className="bg-zinc-900 rounded-2xl border-2 border-dashed border-white/6 text-center py-16 text-zinc-500">
          <p className="text-5xl mb-4">📸</p>
          <p className="font-black text-lg">{t("No photo submissions yet")}</p>
          <p className="text-sm mt-1">{t("When clients submit their progress photos, they will appear here.")}</p>
        </div>
      )}

      {/* Client Photo Cards */}
      {clientsWithCheckins.map((client, ci) => {
        const entries = checkins[client.id]?.entries || []
        return (
          <div key={client.id} className="bg-zinc-900 rounded-2xl border border-white/6 overflow-hidden animate-slide-up" style={{ animationFillMode: t('both'), animationDelay: `${ci * 0.08}s` }}>
            {/* Client Header */}
            <div className="px-6 py-4 border-b border-white/4 flex items-center gap-3" style={{ background: S.dark }}>
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center text-xs font-black"
                style={{ background: S.amber, color: S.dark }}
              >
                {client.avatar}
              </div>
              <div>
                <p className="font-black text-white">{client.name}</p>
                <p className="text-xs text-zinc-500">{client.email} · {entries.length} check-in{entries.length !== 1 ? t('s') : t('')}</p>
              </div>
            </div>

            {/* Photo Entries */}
            <div className="p-4 space-y-4">
              {[...entries].reverse().map((entry, ei) => (
                <div key={ei} className="border border-white/4 rounded-xl p-4 bg-white/3">
                  <div className="flex flex-col gap-3 mb-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Tag color={entry.type === 'initial' ? t('amber') : t('green')}>
                          {entry.type === 'initial' ? t('Initial') : t('Check-in')}
                        </Tag>
                        <span className="text-[10px] text-zinc-500 font-bold">{formatDate(entry.date)}</span>
                      </div>
                      {entry.weight && (
                        <div className="px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-xs font-black">
                          {entry.weight} kg
                        </div>
                      )}
                    </div>
                    
                    {entry.measurements && (
                      <div className="flex flex-wrap gap-2">
                        {[
                          { label: t('Chest'), val: entry.measurements.chest },
                          { label: t('Waist'), val: entry.measurements.waist },
                          { label: t('Hips'), val: entry.measurements.hips },
                          { label: t('Arms'), val: entry.measurements.arms },
                          { label: t('Thighs'), val: entry.measurements.thighs },
                        ].filter(m => m.val).map(m => (
                          <div key={m.label} className="bg-black/20 border border-white/5 rounded-lg px-2.5 py-1 flex items-baseline gap-1.5">
                            <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{m.label}</span>
                            <span className="text-xs font-black text-amber-500">{m.val}<span className="text-[10px] text-amber-500/50 ml-0.5">cm</span></span>
                          </div>
                        ))}
                      </div>
                    )}
                    
                    {entry.habits && (
                      <div className="flex flex-wrap gap-2 pt-2 mt-2 border-t border-white/5">
                         <Tag color={entry.habits.sleep >= 7 ? 'green' : entry.habits.sleep <= 4 ? 'red' : 'amber'}>
                           🛌 Sleep {entry.habits.sleep}/10
                         </Tag>
                         <Tag color={entry.habits.stress <= 4 ? 'green' : entry.habits.stress >= 8 ? 'red' : 'amber'}>
                           🤯 Stress {entry.habits.stress}/10
                         </Tag>
                         <Tag color={entry.habits.diet >= 8 ? 'green' : entry.habits.diet <= 4 ? 'red' : 'amber'}>
                           🥗 Diet {entry.habits.diet}/10
                         </Tag>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {['front', 'side', 'back'].map(view => (
                      <div key={view} className="group relative">
                        <button
                          onClick={() => setExpandedImg(entry.photos?.[view])}
                          className="w-full block"
                        >
                          {entry.photos?.[view] ? (
                            <img
                              src={entry.photos[view]}
                              alt={`${view} view`}
                              className="w-full h-48 object-cover rounded-xl border border-white/6 group-hover:border-amber-400 group-hover:shadow-lg transition-all"
                            />
                          ) : (
                            <div className="w-full h-48 rounded-xl border-2 border-dashed border-white/6 flex items-center justify-center text-zinc-600">
                              {t("No photo")}
                            </div>
                          )}
                        </button>
                        <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest text-center mt-2">{view}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      })}

      {/* Pending Clients */}
      {clientsWithoutCheckins.length > 0 && (
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5">
          <p className="text-xs font-black text-zinc-500 uppercase tracking-widest mb-3">{t("Awaiting Photos")}</p>
          <div className="flex flex-wrap gap-2">
            {clientsWithoutCheckins.map(c => (
              <div key={c.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/3 border border-white/4">
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black"
                  style={{ background: S.dark, color: S.amber }}
                >
                  {c.avatar}
                </div>
                <span className="text-xs font-bold text-zinc-400">{c.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expanded Image Viewer */}
      {expandedImg && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setExpandedImg(null)}
        >
          <div className="relative max-w-2xl max-h-[85vh]" onClick={e => e.stopPropagation()}>
            <img src={expandedImg} alt="Full view" className="max-w-full max-h-[85vh] rounded-2xl object-contain" />
            <button
              onClick={() => setExpandedImg(null)}
              className="absolute -top-3 -right-3 w-10 h-10 bg-zinc-900 rounded-full shadow-lg flex items-center justify-center text-zinc-300 font-black hover:bg-red-500/10 hover:text-red-400 transition"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Daily Check-ins Tab
// ═══════════════════════════════════════════════════════════════
function buildCheckinLink() {
  if (typeof window === 'undefined') return ''
  const url = new URL(window.location.origin + window.location.pathname)
  url.searchParams.set('tab', 'daily')
  url.hash = 'daily-checkin'
  return url.toString()
}

function AdminDailyCheckinsTab({ clients }) {
  const { t } = useTranslation()
  const checkinToneColors = {
    green: S.green,
    amber: S.amber,
    red: S.red,
    slate: '#A1A1AA',
  }
  const [date, setDate] = useState(() => getYesterdayLocalDateString())
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [clientFilter, setClientFilter] = useState('all')
  const [attentionOnly, setAttentionOnly] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    const loadCheckins = async () => {
      try {
        const { data, error: fetchError } = await supabase
          .from('daily_checkins')
          .select('*')
          .eq('checkin_date', date)
          .order('submitted_at', { ascending: false })

        if (fetchError) throw fetchError
        if (active) setRows(data || [])
      } catch (fetchError) {
        if (active) setError(fetchError.message || 'Failed to load check-ins')
      } finally {
        if (active) setLoading(false)
      }
    }

    loadCheckins()
    return () => { active = false }
  }, [date, reloadTick])

  const checkinsByClient = {}
  rows.forEach(row => { checkinsByClient[row.client_id] = row })

  const clientIds = new Set(clients.map(client => client.id))
  const dateRows = rows.filter(row => clientIds.has(row.client_id))
  const submittedCount = dateRows.length
  const missingCount = Math.max(0, clients.length - submittedCount)
  const difficultCount = dateRows.filter(row => row.day_rating === 'difficult').length
  const poorRecoveryCount = dateRows.filter(row => row.recovery === 'poor').length
  const offPlanCount = dateRows.filter(row => row.nutrition_adherence === 'off_plan').length

  const filteredEntries = clients
    .filter(client => clientFilter === 'all' || client.id === clientFilter)
    .map(client => ({ client, checkin: checkinsByClient[client.id] }))
    .filter(({ checkin }) => !attentionOnly || (checkin && checkinNeedsAttention(checkin)))

  const submittedEntries = filteredEntries.filter(entry => entry.checkin)
  const missingEntries = filteredEntries.filter(entry => !entry.checkin)

  async function copyCheckinLink() {
    const link = buildCheckinLink()
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (copyError) {
      console.error('Failed to copy check-in link', copyError)
      setError(copyError.message || 'Failed to copy link')
    }
  }

  if (loading) {
    return (
      <div className="text-center py-20 text-zinc-500">
        <p className="text-4xl mb-4 animate-pulse-soft">✅</p>
        <p className="font-bold">{t('Loading check-ins...')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-white">{t('Daily Check-ins')}</h2>
          <p className="text-sm text-zinc-500 mt-1">
            {formatCheckinDate(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={event => {
              if (event.target.value) setDate(event.target.value)
            }}
            className="px-3 py-2 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 transition"
          />
          <button
            type="button"
            onClick={() => setDate(getYesterdayLocalDateString())}
            className="px-3 py-2 rounded-xl text-xs font-black border border-white/8 bg-white/3 text-zinc-300 hover:text-white hover:border-white/15 transition"
          >
            {t('Yesterday')}
          </button>
          <button
            type="button"
            onClick={copyCheckinLink}
            className="px-3 py-2 rounded-xl text-xs font-black border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/15 transition"
          >
            {copied ? `✓ ${t('Copied')}` : `🔗 ${t('Copy client link')}`}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: t('Submitted'), value: submittedCount, color: S.green },
          { label: t('Missing'), value: missingCount, color: '#A1A1AA' },
          { label: t('Difficult day'), value: difficultCount, color: S.red },
          { label: t('Poor recovery'), value: poorRecoveryCount, color: S.amber },
          { label: t('Off plan'), value: offPlanCount, color: S.red },
        ].map((stat, index) => (
          <div
            key={stat.label}
            className="bg-zinc-900 rounded-2xl border border-white/6 p-4 animate-slide-up"
            style={{ animationFillMode: 'both', animationDelay: `${index * 0.05}s` }}
          >
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">{stat.label}</p>
            <p className="text-2xl font-black" style={{ color: stat.color }}>{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="bg-zinc-900 rounded-2xl border border-white/6 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <select
          value={clientFilter}
          onChange={event => setClientFilter(event.target.value)}
          className="px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 transition"
        >
          <option value="all">{t('All Clients')}</option>
          {clients.map(client => (
            <option key={client.id} value={client.id}>{client.name || client.email}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setAttentionOnly(value => !value)}
          aria-pressed={attentionOnly}
          className={`px-3 py-2.5 rounded-xl text-xs font-black border transition ${
            attentionOnly
              ? 'bg-red-500/15 border-red-500/30 text-red-400'
              : 'bg-white/3 border-white/6 text-zinc-400 hover:text-white'
          }`}
        >
          ⚠ {t('Needs attention')}
        </button>
        <button
          type="button"
          onClick={() => setReloadTick(value => value + 1)}
          className="sm:ml-auto px-3 py-2.5 rounded-xl text-xs font-black border border-white/6 bg-white/3 text-zinc-400 hover:text-white transition"
        >
          {t('Refresh')}
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-sm font-bold">
          <span>⚠</span>
          <span>{error}</span>
        </div>
      )}

      {clients.length === 0 ? (
        <div className="bg-zinc-900 rounded-2xl border-2 border-dashed border-white/6 text-center py-16 text-zinc-500">
          <p className="text-4xl mb-3">👥</p>
          <p className="font-black text-lg text-white">{t('No clients yet')}</p>
        </div>
      ) : filteredEntries.length === 0 && attentionOnly ? (
        <div className="bg-zinc-900 rounded-2xl border-2 border-dashed border-white/6 text-center py-16 text-zinc-500">
          <p className="text-4xl mb-3">✅</p>
          <p className="font-black text-lg text-white">{t('No clients match this filter.')}</p>
        </div>
      ) : (
        <>
          {submittedEntries.length === 0 && (
            <div className="bg-zinc-900 rounded-2xl border-2 border-dashed border-white/6 text-center py-12 text-zinc-500">
              <p className="text-4xl mb-3">✅</p>
              <p className="font-black text-lg text-white">{t('No check-ins for this date')}</p>
              <p className="text-sm mt-1">{t('Clients who complete their check-in will appear here.')}</p>
            </div>
          )}

          {submittedEntries.map(({ client, checkin }, index) => {
            const needsAttention = checkinNeedsAttention(checkin)
            return (
              <div
                key={client.id}
                className="bg-zinc-900 rounded-2xl border overflow-hidden animate-slide-up"
                style={{
                  borderColor: needsAttention ? 'rgba(239,68,68,0.35)' : 'rgba(255,255,255,0.06)',
                  animationFillMode: 'both',
                  animationDelay: `${index * 0.05}s`,
                }}
              >
                <div className="px-5 py-4 border-b border-white/5 flex flex-wrap items-center gap-3" style={{ background: S.dark }}>
                  <AvatarCircle user={client} size={40} />
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-white truncate">{client.name}</p>
                    <p className="text-xs text-zinc-500 truncate">{client.email}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Tag color={needsAttention ? 'red' : 'green'}>
                      {needsAttention ? t('Needs attention') : t('On track')}
                    </Tag>
                    <span className="text-[10px] text-zinc-500 font-bold">
                      {new Date(checkin.submitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DAILY_CHECKIN_QUESTIONS.map(question => {
                    const option = getCheckinOption(question.key, checkin[question.key])
                    const tone = getCheckinAnswerTone(question.key, checkin[question.key])
                    return (
                      <div key={question.key} className="rounded-xl border border-white/5 bg-white/3 px-3 py-2">
                        <p className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold leading-tight">
                          {t(question.question)}
                        </p>
                        <p className="text-xs font-black mt-0.5" style={{ color: checkinToneColors[tone] }}>
                          {option ? t(option.label) : '—'}
                        </p>
                      </div>
                    )
                  })}
                </div>
                {checkin.notes && (
                  <div className="px-4 pb-4">
                    <div className="rounded-xl border border-amber-500/15 bg-amber-500/5 px-3 py-2.5">
                      <p className="text-[9px] uppercase tracking-wider font-bold text-amber-500/80">{t('Additional notes')}</p>
                      <p className="text-sm text-zinc-200 font-semibold whitespace-pre-wrap mt-1">{checkin.notes}</p>
                    </div>
                  </div>
                )}
              </div>
            )
          })}

          {missingEntries.length > 0 && (
            <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <p className="text-xs font-black text-zinc-500 uppercase tracking-widest">{t('Not submitted')}</p>
                <Tag color="slate">{missingEntries.length}</Tag>
              </div>
              <div className="space-y-2">
                {missingEntries.map(({ client }) => {
                  const link = buildCheckinLink()
                  const message = encodeURIComponent(`Hi ${client.name}, please complete your daily check-in: ${link}`)
                  return (
                    <div key={client.id} className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/3 px-3 py-2">
                      <AvatarCircle user={client} size={28} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-zinc-300 truncate">{client.name}</p>
                        <p className="text-[10px] text-zinc-500 truncate">{client.email}</p>
                      </div>
                      {client.whatsapp && (
                        <a
                          href={`https://wa.me/${client.whatsapp.replace(/[^\d]/g, '')}?text=${message}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 text-[10px] font-black hover:bg-emerald-500/15 transition"
                        >
                          {t('Remind')}
                        </a>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Push Notifications Tab
// ═══════════════════════════════════════════════════════════════
const DEFAULT_PUSH_SETTINGS = {
  dailyEnabled: true,
  reminderTime: '20:00',
  timezone: 'Africa/Cairo',
  titleEn: 'Daily check-in reminder',
  bodyEn: 'How did yesterday go? Take a minute to check in.',
  titleAr: 'تذكير بالتسجيل اليومي',
  bodyAr: 'كيف كان يوم أمس؟ خذ دقيقة لتسجيل حالتك.',
}

function AdminPushNotificationsTab({ clients }) {
  const { t } = useTranslation()
  const [settings, setSettings] = useState(DEFAULT_PUSH_SETTINGS)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsNotice, setSettingsNotice] = useState(null)
  const [subscriberCount, setSubscriberCount] = useState(null)
  const [logs, setLogs] = useState([])
  const [logsLoading, setLogsLoading] = useState(true)
  const [sendForm, setSendForm] = useState({
    audience: 'all',
    clientId: clients[0]?.id || '',
    targetDate: getYesterdayLocalDateString(),
    title: 'Daily check-in reminder',
    body: 'How did yesterday go? Take a minute to check in.',
    url: '/?tab=daily#daily-checkin',
  })
  const [sending, setSending] = useState(false)
  const [sendResult, setSendResult] = useState(null)
  const [sendError, setSendError] = useState(null)

  useEffect(() => {
    let active = true

    async function load() {
      setLogsLoading(true)
      try {
        const [settingsResult, logsResult, countResult] = await Promise.all([
          supabase.from('system').select('data').eq('id', 'push_settings').maybeSingle(),
          supabase
            .from('push_delivery_log')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(20),
          supabase.rpc('get_push_subscriber_count'),
        ])

        if (!active) return

        const push = settingsResult.data?.data?.push
        if (push) setSettings({ ...DEFAULT_PUSH_SETTINGS, ...push })
        setLogs(logsResult.data || [])
        if (typeof countResult.data === 'number') setSubscriberCount(countResult.data)
      } catch (error) {
        if (active) setSendError(error.message || 'Failed to load push settings')
      } finally {
        if (active) setLogsLoading(false)
      }
    }

    load()
    return () => { active = false }
  }, [])

  async function saveSettings() {
    const timeMatch = String(settings.reminderTime || '').match(/^(\d{2}):(\d{2})$/)
    if (!timeMatch) {
      setSettingsNotice({ kind: 'error', text: t('Choose a valid reminder time.') })
      return
    }

    setSettingsSaving(true)
    setSettingsNotice(null)
    try {
      const { error } = await supabase.from('system').upsert({
        id: 'push_settings',
        data: { push: settings },
      }, { onConflict: 'id' })
      if (error) throw error
      setSettingsNotice({ kind: 'success', text: t('Settings saved') })
    } catch (error) {
      setSettingsNotice({ kind: 'error', text: error.message || t('Could not save settings.') })
    } finally {
      setSettingsSaving(false)
    }
  }

  async function refreshLogs() {
    const { data } = await supabase
      .from('push_delivery_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20)
    setLogs(data || [])
    const { data: countData } = await supabase.rpc('get_push_subscriber_count')
    if (typeof countData === 'number') setSubscriberCount(countData)
  }

  async function sendNotification() {
    setSending(true)
    setSendError(null)
    setSendResult(null)

    try {
      if (!sendForm.title.trim()) throw new Error(t('Add a notification title.'))
      if (!sendForm.body.trim()) throw new Error(t('Add a notification message.'))
      if (sendForm.audience === 'client' && !sendForm.clientId) {
        throw new Error(t('Select a client.'))
      }

      const data = await invokeSendPush({
        mode: 'manual',
        audience: sendForm.audience,
        clientId: sendForm.audience === 'client' ? sendForm.clientId : undefined,
        targetDate: sendForm.audience === 'missing' ? sendForm.targetDate : undefined,
        title: sendForm.title.trim(),
        body: sendForm.body.trim(),
        url: sendForm.url,
      })

      setSendResult(data)
      await refreshLogs()
    } catch (error) {
      setSendError(error.message || t('Could not send notification.'))
    } finally {
      setSending(false)
    }
  }

  // End-to-end test: pushes a notification to this coach's own browser so the
  // whole pipeline (permission → subscription → Edge Function → delivery) can
  // be verified in one click.
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState(null)

  async function sendTestToMe() {
    setTesting(true)
    setTestResult(null)
    try {
      const data = await invokeSendPush({
        mode: 'manual',
        audience: 'me',
        title: '🔔 AT Fitness test',
        body: 'Notifications are working! You will receive client reminders at the configured time.',
        url: '/?tab=daily#daily-checkin',
      })
      if (!data?.sent) {
        setTestResult({
          ok: false,
          text: t('Nothing was delivered — enable push notifications in your browser for this site first (click the bell in the client portal), then try again.'),
        })
      } else {
        setTestResult({ ok: true, text: t('Test notification sent — check your device!') })
      }
      await refreshLogs()
    } catch (error) {
      setTestResult({ ok: false, text: error.message || t('Could not send the test notification.') })
    } finally {
      setTesting(false)
    }
  }

  const selectedClient = clients.find(client => client.id === sendForm.clientId)

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-white">{t('Push Notifications')}</h2>
          <p className="text-sm text-zinc-500 mt-1">
            {t('Send a notification now, or let the daily check-in reminder run automatically.')}
          </p>
        </div>
        <Tag color="amber">
          {subscriberCount === null ? '—' : subscriberCount} {t('subscribed clients')}
        </Tag>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">{t('Daily reminder')}</p>
              <h3 className="text-lg font-black text-white">{t('Automatic check-in reminder')}</h3>
            </div>
            <button
              type="button"
              onClick={() => setSettings(previous => ({ ...previous, dailyEnabled: !previous.dailyEnabled }))}
              className="px-3 py-2 rounded-xl text-[10px] font-black border transition"
              style={settings.dailyEnabled
                ? { background: S.greenBg, borderColor: S.greenBdr, color: S.green }
                : { background: 'rgba(255,255,255,0.03)', borderColor: 'rgba(255,255,255,0.08)', color: '#71717A' }}
            >
              {settings.dailyEnabled ? t('On') : t('Off')}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-widest mb-1.5">
                {t('Reminder time')}
              </label>
              <input
                type="time"
                step="60"
                value={settings.reminderTime}
                onChange={event => setSettings(previous => ({ ...previous, reminderTime: event.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-950 text-white text-sm focus:outline-none focus:border-amber-400 transition"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-widest mb-1.5">
                {t('Time zone')}
              </label>
              <div className="px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-950 text-zinc-400 text-sm">
                {settings.timezone || 'Africa/Cairo'}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <Field
              label={t('English title')}
              value={settings.titleEn}
              onChange={value => setSettings(previous => ({ ...previous, titleEn: value }))}
            />
            <textarea
              value={settings.bodyEn}
              onChange={event => setSettings(previous => ({ ...previous, bodyEn: event.target.value }))}
              rows={2}
              maxLength={500}
              placeholder={t('English message')}
              className="w-full px-4 py-2.5 rounded-xl text-sm text-white placeholder-zinc-600 focus:outline-none transition resize-none"
              style={{ background: '#18181B', border: '1px solid rgba(255,255,255,0.08)' }}
            />
            <Field
              label={t('Arabic title')}
              value={settings.titleAr}
              onChange={value => setSettings(previous => ({ ...previous, titleAr: value }))}
            />
            <textarea
              value={settings.bodyAr}
              onChange={event => setSettings(previous => ({ ...previous, bodyAr: event.target.value }))}
              rows={2}
              maxLength={500}
              placeholder={t('Arabic message')}
              dir="rtl"
              className="w-full px-4 py-2.5 rounded-xl text-sm text-white placeholder-zinc-600 focus:outline-none transition resize-none"
              style={{ background: '#18181B', border: '1px solid rgba(255,255,255,0.08)' }}
            />
          </div>

          <p className="mt-3 text-[10px] text-zinc-500 leading-relaxed">
            {t('The scheduler checks every minute and sends the reminder once the configured Cairo time is reached (once per client per day). It goes only to clients who have not submitted the previous day check-in.')}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Btn onClick={saveSettings} disabled={settingsSaving}>
              {settingsSaving ? t('Saving...') : t('Save settings')}
            </Btn>
            <Btn variant="outline" onClick={sendTestToMe} disabled={testing}>
              {testing ? t('Sending...') : `🔔 ${t('Send me a test')}`}
            </Btn>
            {settingsNotice && (
              <span
                className="text-xs font-bold"
                style={{ color: settingsNotice.kind === 'success' ? S.green : S.red }}
              >
                {settingsNotice.text}
              </span>
            )}
          </div>
          {testResult && (
            <div
              className="mt-3 px-3 py-2 rounded-xl text-xs font-bold"
              style={{
                color: testResult.ok ? S.green : S.red,
                background: testResult.ok ? S.greenBg : S.redBg,
                border: `1px solid ${testResult.ok ? S.greenBdr : 'rgba(239,68,68,0.3)'}`,
              }}
            >
              {testResult.ok ? '✅ ' : '⚠️ '}{testResult.text}
            </div>
          )}
        </div>

        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
          <div className="mb-5">
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">{t('Manual notification')}</p>
            <h3 className="text-lg font-black text-white">{t('Send now')}</h3>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-widest mb-1.5">
                {t('Audience')}
              </label>
              <select
                value={sendForm.audience}
                onChange={event => setSendForm(previous => ({ ...previous, audience: event.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-950 text-white text-sm focus:outline-none focus:border-amber-400 transition"
              >
                <option value="all">{t('All Clients')}</option>
                <option value="missing">{t('Clients missing check-in')}</option>
                <option value="client">{t('One client')}</option>
              </select>
            </div>

            {sendForm.audience === 'missing' && (
              <div>
                <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-widest mb-1.5">
                  {t('Target date')}
                </label>
                <input
                  type="date"
                  value={sendForm.targetDate}
                  onChange={event => setSendForm(previous => ({ ...previous, targetDate: event.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-950 text-white text-sm focus:outline-none focus:border-amber-400 transition"
                />
              </div>
            )}

            {sendForm.audience === 'client' && (
              <div>
                <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-widest mb-1.5">
                  {t('Client')}
                </label>
                <select
                  value={sendForm.clientId}
                  onChange={event => setSendForm(previous => ({ ...previous, clientId: event.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-950 text-white text-sm focus:outline-none focus:border-amber-400 transition"
                >
                  {clients.map(client => (
                    <option key={client.id} value={client.id}>{client.name || client.email}</option>
                  ))}
                </select>
              </div>
            )}

            <Field
              label={t('Notification title')}
              value={sendForm.title}
              onChange={value => setSendForm(previous => ({ ...previous, title: value }))}
            />
            <textarea
              value={sendForm.body}
              onChange={event => setSendForm(previous => ({ ...previous, body: event.target.value }))}
              rows={3}
              maxLength={500}
              placeholder={t('Notification message')}
              className="w-full px-4 py-2.5 rounded-xl text-sm text-white placeholder-zinc-600 focus:outline-none transition resize-none"
              style={{ background: '#18181B', border: '1px solid rgba(255,255,255,0.08)' }}
            />
            <Field
              label={t('Link (optional)')}
              value={sendForm.url}
              onChange={value => setSendForm(previous => ({ ...previous, url: value }))}
            />
          </div>

          <p className="mt-3 text-[10px] text-zinc-500 leading-relaxed">
            {t('Clients must enable phone reminders in their Daily tab before they can receive notifications.')}
          </p>

          {sendError && (
            <div className="mt-3 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-bold">
              {sendError}
            </div>
          )}

          {sendResult && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { label: t('Targeted'), value: sendResult.targeted, color: S.text },
                { label: t('Sent'), value: sendResult.sent, color: S.green },
                { label: t('Failed'), value: sendResult.failed, color: S.red },
              ].map(item => (
                <div key={item.label} className="rounded-xl border border-white/6 bg-white/3 px-2 py-2 text-center">
                  <p className="text-lg font-black" style={{ color: item.color }}>{item.value ?? 0}</p>
                  <p className="text-[9px] font-bold text-zinc-500 uppercase tracking-wider">{item.label}</p>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4">
            <Btn onClick={sendNotification} disabled={sending} full>
              {sending ? t('Sending...') : selectedClient && sendForm.audience === 'client' ? `${t('Send to')} ${selectedClient.name}` : t('Send notification')}
            </Btn>
          </div>
        </div>
      </div>

      <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">{t('Delivery log')}</p>
            <h3 className="text-lg font-black text-white">{t('Recent notifications')}</h3>
          </div>
          <button
            type="button"
            onClick={refreshLogs}
            className="px-3 py-2 rounded-xl text-xs font-black border border-white/6 bg-white/3 text-zinc-400 hover:text-white transition"
          >
            {t('Refresh')}
          </button>
        </div>

        {logsLoading ? (
          <div className="py-10 text-center text-zinc-500">
            <span className="inline-block w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
            <p className="mt-2 text-xs font-bold">{t('Loading notifications...')}</p>
          </div>
        ) : logs.length === 0 ? (
          <div className="text-center py-10 text-zinc-500 border-2 border-dashed border-white/6 rounded-xl">
            <p className="text-3xl mb-2">🔔</p>
            <p className="text-sm font-bold">{t('No notifications sent yet')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {logs.map(log => {
              const client = clients.find(item => item.id === log.client_id)
              return (
                <div key={log.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-white/3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black text-white truncate">{client?.name || client?.email || t('Client')}</p>
                    <p className="text-[10px] text-zinc-500">
                      {log.kind === 'daily_checkin' ? t('Daily reminder') : t('Manual')}
                      {log.target_date ? ` · ${formatCheckinDate(log.target_date)}` : ''}
                      {log.created_at ? ` · ${new Date(log.created_at).toLocaleString()}` : ''}
                    </p>
                    {log.error && <p className="text-[10px] text-red-400 mt-0.5 break-words">{log.error}</p>}
                  </div>
                  <Tag color={log.status === 'sent' ? 'green' : log.status === 'failed' ? 'red' : 'amber'}>
                    {log.status === 'sent' ? t('Sent') : log.status === 'failed' ? t('Failed') : t('Pending')}
                  </Tag>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Grocery Prices Tab
// ═══════════════════════════════════════════════════════════════
function AdminGroceryPricesTab({ plans }) {
  const { t } = useTranslation();
  const [prices, setPrices] = useState({})
  const [loading, setLoading] = useState(true)
  const [newItem, setNewItem] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const [saving, setSaving] = useState(false)
  
  // Dynamically extract all unique ingredients present in any diet plan
  const allIngredients = (plans || []).reduce((acc, plan) => {
    const diet = plan.diet || []
    
    // Handle both flat array and weekly object { mon: [], ... }
    const meals = Array.isArray(diet) 
      ? diet 
      : Object.values(diet).flat()

    meals.forEach(meal => {
      if (meal && meal.items) {
        meal.items.forEach(item => {
          const name = (item.item || '').trim().toLowerCase()
          if (name) acc.add(name)
        })
      }
    })
    return acc
  }, new Set())

  // Find ingredients missing from prices
  const missingIngredients = Array.from(allIngredients)
    .filter(name => typeof prices[name] !== 'number')
    .sort((a, b) => a.localeCompare(b))

  // Load prices from Supabase
  useEffect(() => {
    const fetchPrices = async () => {
      const { data } = await supabase.from('system').select("data").eq('id', 'groceryPrices').maybeSingle()
      if (data?.data?.prices) {
        setPrices(data.data.prices)
      } else {
        // Missing record or keys, initialize it safely
        await supabase.from('system').upsert({ id: t('groceryPrices'), data: { prices: {} } }, { onConflict: t('id') })
      }
      setLoading(false)
    }
    fetchPrices()

    const sub = supabase.channel('system_grocery').on('postgres_changes', { event: t('*'), schema: t('public'), table: t('system'), filter: t('id=eq.groceryPrices') }, payload => {
      if (payload.new?.data?.prices) setPrices(payload.new.data.prices)
    }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [])

  async function savePrices(updated) {
    setSaving(true)
    try {
      await supabase.from('system').update({ data: { prices: updated } }).eq('id', 'groceryPrices')
      setPrices(updated)
    } catch (err) {
      console.error('Error saving grocery prices:', err)
    }
    setSaving(false)
  }

  function addIngredient() {
    if (!newItem.trim() || !newPrice) return
    const key = newItem.trim().toLowerCase()
    const updated = { ...prices, [key]: Number(newPrice) }
    savePrices(updated)
    setNewItem('')
    setNewPrice('')
  }

  function updatePrice(key, val) {
    const updated = { ...prices, [key]: Number(val) }
    savePrices(updated)
  }

  function deleteIngredient(key) {
    const updated = { ...prices }
    delete updated[key]
    savePrices(updated)
  }

  const sortedKeys = Object.keys(prices).sort()

  if (loading) {
    return (
      <div className="text-center py-20 text-zinc-500">
        <p className="text-4xl mb-4 animate-pulse-soft">🛒</p>
        <p className="font-bold">{t("Loading grocery prices...")}</p>
      </div>
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold mb-0.5">{t("Ingredient Pricing")}</p>
          <h3 className="text-2xl font-black text-white">{t("Grocery Prices")}</h3>
          <p className="text-sm text-zinc-400 mt-0.5">
            {t("Set prices per")} <span className="font-bold text-amber-600">{t("kilogram (EGP/kg)")}</span> {t("— used in client grocery lists")}
          </p>
        </div>
        {saving && (
          <span className="text-xs font-bold text-amber-500 animate-pulse-soft">{t("Saving...")}</span>
        )}
      </div>

      {/* Add new ingredient */}
      <div className="flex items-end gap-3 mb-6 p-4 bg-white/3 rounded-2xl border border-white/6">
        <div className="flex-1">
          <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("Ingredient Name")}</label>
          <input
            type="text"
            value={newItem}
            onChange={e => setNewItem(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addIngredient()}
            placeholder="e.g. Chicken Breast"
            className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 transition placeholder-zinc-600"
            style={{ fontFamily: "'Outfit',sans-serif" }}
          />
        </div>
        <div className="w-36">
          <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("Price (EGP/kg)")}</label>
          <input
            type="number"
            value={newPrice}
            onChange={e => setNewPrice(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addIngredient()}
            placeholder="0"
            className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm font-bold focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 transition"
            style={{ fontFamily: "'Outfit',sans-serif" }}
          />
        </div>
        <Btn onClick={addIngredient} disabled={!newItem.trim() || !newPrice}>
          {t("＋ Add")}
        </Btn>
      </div>

      {/* Needs Pricing section */}
      {missingIngredients.length > 0 && (
        <div className="mb-6 p-4 bg-red-500/10 border border-red-500/20 rounded-2xl">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-xl">⚠️</span>
            <h4 className="font-black text-red-100">{t("Action Required: Unpriced Ingredients")}</h4>
          </div>
          <p className="text-sm text-red-200/80 mb-4">
            The following items are used in your clients' compiled diet plans but do not have a price assigned yet. Clients will see "Unknown" for these prices.
          </p>
          <div className="space-y-2 max-h-60 overflow-y-auto pr-2">
            {missingIngredients.map((name, i) => (
              <div
                key={name}
                className="flex items-center flex-wrap gap-3 px-4 py-3 bg-zinc-900 border border-red-500/20 rounded-xl animate-slide-up"
                style={{ animationFillMode: t('both'), animationDelay: `${i * 0.03}s` }}
              >
                <div className="w-2 h-2 flex-shrink-0 rounded-full bg-red-400" />
                <span className="flex-1 text-sm font-bold text-white capitalize">{name}</span>
                <div className="relative w-32 flex-shrink-0">
                  <input
                    type="number"
                    placeholder="0"
                    onKeyDown={e => {
                      if (e.key === 'Enter' && e.target.value.trim() !== '') {
                        updatePrice(name, e.target.value)
                      }
                    }}
                    onBlur={e => {
                      if (e.target.value.trim() !== '') {
                        updatePrice(name, e.target.value)
                      }
                    }}
                    className="w-full px-3 py-1.5 pr-14 rounded-lg border border-red-500/30 text-sm font-bold text-white focus:outline-none focus:border-red-400 transition"
                    style={{ fontFamily: "'Outfit',sans-serif", background: t('rgba(255,255,255,0.02)') }}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-black uppercase text-red-500/70">{t("EGP/kg")}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Configured Ingredients header */}
      {sortedKeys.length > 0 && (
        <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold mb-3">{t("Configured Ingredients")}</p>
      )}

      {/* Ingredients list */}
      {sortedKeys.length === 0 ? (
        <div className="text-center py-16 border-2 border-dashed border-white/6 rounded-2xl text-zinc-500">
          <p className="text-4xl mb-3">🛒</p>
          <p className="font-bold">{t("No ingredient prices set")}</p>
          <p className="text-sm">{t("Add ingredients above to start building your price list.")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {sortedKeys.map((key, i) => (
            <div
              key={key}
              className="flex items-center gap-3 px-4 py-3 bg-zinc-900 border border-white/6 rounded-xl hover:border-amber-300 transition-all group animate-slide-up"
              style={{ animationFillMode: t('both'), animationDelay: `${i * 0.03}s` }}
            >
              <div className="w-2 h-2 flex-shrink-0 rounded-full bg-amber-400" />
              <span className="flex-1 text-sm font-bold text-zinc-100 capitalize">{key}</span>
              <div className="relative w-32 flex-shrink-0">
                <input
                  type="number"
                  value={prices[key]}
                  onChange={e => updatePrice(key, e.target.value)}
                  className="w-full px-3 py-1.5 pr-14 rounded-lg border border-white/6 text-sm font-bold text-white focus:outline-none focus:border-amber-400 transition"
                  style={{ fontFamily: "'Outfit',sans-serif" }}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-500">{t("EGP/kg")}</span>
              </div>
              <button
                onClick={() => deleteIngredient(key)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-600 hover:bg-red-500/10 hover:text-red-500 transition opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Summary */}
      {sortedKeys.length > 0 && (
        <div className="mt-4 text-right">
          <Tag color="slate">{sortedKeys.length} ingredient{sortedKeys.length !== 1 ? t('s') : t('')} priced</Tag>
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Educate Tab (Resource Manager)
// ═══════════════════════════════════════════════════════════════
function AdminEducateTab() {
  const { t } = useTranslation();
  const [resources, setResources] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)

  // Form state
  const [formType, setFormType] = useState('paragraph') // paragraph | pdf | video
  const [formTitle, setFormTitle] = useState('')
  const [formContent, setFormContent] = useState('')
  const [formUrl, setFormUrl] = useState('')
  const [formFileData, setFormFileData] = useState('')
  const [formFileName, setFormFileName] = useState('')
  const [formAccessLevel, setFormAccessLevel] = useState('free')

  // Load resources from Supabase
  useEffect(() => {
    const fetchResources = async () => {
      const { data } = await supabase.from('system').select("data").eq('id', 'educate').maybeSingle()
      if (data?.data?.resources) {
        setResources(data.data.resources)
      } else {
        // Initialize if not present or missing keys safely
        await supabase.from('system').upsert({ id: t('educate'), data: { resources: [] } }, { onConflict: t('id') })
      }
      setLoading(false)
    }
    fetchResources()

    const sub = supabase.channel('system_educate').on('postgres_changes', { event: t('*'), schema: t('public'), table: t('system'), filter: t('id=eq.educate') }, payload => {
      if (payload.new?.data?.resources) setResources(payload.new.data.resources)
    }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [])

  async function saveResources(updated) {
    try {
      await supabase.from('system').update({ data: { resources: updated } }).eq('id', 'educate')
    } catch (err) {
      console.error('Error saving resources:', err)
    }
  }

  function resetForm() {
    setFormType('paragraph')
    setFormTitle('')
    setFormContent("")
    setFormUrl('')
    setFormFileData('')
    setFormFileName('')
    setFormAccessLevel('free')
    setEditingId(null)
    setShowForm(false)
  }

  function startEdit(res) {
    setEditingId(res.id)
    setFormType(res.type)
    setFormTitle(res.title)
    setFormContent(res.content || '')
    setFormUrl(res.url || '')
    setFormFileData(res.fileData || '')
    setFormFileName(res.fileName || '')
    setFormAccessLevel(res.accessLevel || 'free')
    setShowForm(true)
  }

  function handleSave() {
    if (!formTitle.trim()) return
    const newRes = {
      id: editingId || 'res_' + Math.random().toString(36).substring(2, 9),
      type: formType,
      title: formTitle.trim(),
      content: formType === 'paragraph' ? formContent : t(''),
      url: formType === 'video' ? formUrl : t(''),
      fileData: formType === 'pdf' ? formFileData : t(''),
      fileName: formType === 'pdf' ? formFileName : t(''),
      accessLevel: formAccessLevel,
      date: new Date().toISOString(),
    }

    let updated
    if (editingId) {
      updated = resources.map(r => r.id === editingId ? newRes : r)
    } else {
      updated = [newRes, ...resources]
    }
    saveResources(updated)
    setResources(updated)
    resetForm()
  }

  function handleDelete(id) {
    const updated = resources.filter(r => r.id !== id)
    saveResources(updated)
    setResources(updated)
  }

  function handlePdfUpload(e) {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 900000) {
      alert("PDF must be under 900KB for Firestore storage. Consider using a link instead.")
      return
    }
    setFormFileName(file.name)
    const reader = new FileReader()
    reader.onload = (ev) => {
      setFormFileData(ev.target.result)
    }
    reader.readAsDataURL(file)
  }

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
    return new Date(iso).toLocaleDateString('en-US', { month: t('short'), day: t('numeric'), year: t('numeric') })
  }

  if (loading) {
    return (
      <div className="text-center py-20 text-zinc-500">
        <p className="text-4xl mb-4 animate-pulse-soft">📖</p>
        <p className="font-bold">{t("Loading resources...")}</p>
      </div>
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold mb-0.5">{t("Educational Content")}</p>
          <h3 className="text-2xl font-black text-white">{t("Educate Your Clients")}</h3>
          <p className="text-sm text-zinc-400 mt-0.5">
            {t("Share articles, PDFs, and videos with all your clients")}
          </p>
        </div>
        <Btn onClick={() => { resetForm(); setShowForm(true) }}>{t("＋ Add Resource")}</Btn>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <div className="mb-6 p-5 bg-white/3 rounded-2xl border border-white/6 animate-slide-up">
          <div className="flex items-center justify-between mb-4">
            <h4 className="font-black text-white">{editingId ? t('Edit Resource') : t('New Resource')}</h4>
            <button onClick={resetForm} className="text-zinc-500 hover:text-white font-black transition">✕</button>
          </div>

          {/* Type selector */}
          <div className="flex gap-2 mb-4">
            {[
              { id: t('paragraph'), icon: t('📝'), label: t('Article / Text') },
              { id: t('pdf'), icon: t('📄'), label: t('PDF Upload') },
              { id: t('video'), icon: t('🎬'), label: t('Video Link') },
            ].map(t => (
              <button
                key={t.id}
                onClick={() => setFormType(t.id)}
                className={`flex-1 py-3 rounded-xl text-xs font-black transition-all border ${formType === t.id
                  ? 'bg-slate-900 text-white border-slate-900 shadow-md'
                  : t('bg-zinc-900 text-zinc-400 border-white/6 hover:border-amber-400')
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>

          {/* Access selector */}
          <div className="mb-4">
            <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("Access Level")}</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'free', label: 'Free', desc: 'Visible to free and pro clients' },
                { id: 'pro', label: 'Pro', desc: 'Locked for free clients' },
              ].map(level => (
                <button
                  key={level.id}
                  type="button"
                  onClick={() => setFormAccessLevel(level.id)}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    formAccessLevel === level.id
                      ? level.id === 'pro'
                        ? 'bg-amber-500/15 border-amber-400 text-amber-300'
                        : 'bg-emerald-500/10 border-emerald-400 text-emerald-300'
                      : 'bg-zinc-900 border-white/6 text-zinc-400 hover:border-white/20'
                  }`}
                >
                  <span className="block text-sm font-black uppercase">{t(level.label)}</span>
                  <span className="block text-[10px] font-bold mt-0.5 opacity-75">{t(level.desc)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div className="mb-3">
            <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("Title")}</label>
            <input
              type="text"
              value={formTitle}
              onChange={e => setFormTitle(e.target.value)}
              placeholder="e.g. Macro Cheat Sheet"
              className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 transition placeholder-zinc-600"
              style={{ fontFamily: "'Outfit',sans-serif" }}
            />
          </div>

          {/* Type-specific fields */}
          {formType === 'paragraph' && (
            <div className="mb-3">
              <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("Content")}</label>
              <textarea
                value={formContent}
                onChange={e => setFormContent(e.target.value)}
                placeholder="Write your article or guide here..."
                rows={8}
                className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 transition placeholder-zinc-600 resize-none"
                style={{ fontFamily: "'Outfit',sans-serif" }}
              />
            </div>
          )}

          {formType === 'pdf' && (
            <div className="mb-3">
              <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("PDF File (max 900KB)")}</label>
              <input
                type="file"
                accept=".pdf"
                onChange={handlePdfUpload}
                className="w-full text-sm text-zinc-400 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border file:border-white/6 file:text-xs file:font-bold file:bg-zinc-900 file:text-zinc-300 hover:file:bg-amber-500/10 hover:file:border-amber-300 transition"
              />
              {formFileName && (
                <p className="text-xs text-green-600 font-bold mt-2">✓ {formFileName} loaded</p>
              )}
            </div>
          )}

          {formType === 'video' && (
            <div className="mb-3">
              <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block mb-1.5">{t("YouTube / Vimeo URL")}</label>
              <input
                type="url"
                value={formUrl}
                onChange={e => setFormUrl(e.target.value)}
                placeholder="https://youtube.com/watch?v=..."
                className="w-full px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 transition placeholder-zinc-600"
                style={{ fontFamily: "'Outfit',sans-serif" }}
              />
              {formUrl && getEmbedUrl(formUrl) && (
                <div className="mt-2 rounded-xl overflow-hidden border border-emerald-500/30 aspect-video">
                  <iframe src={getEmbedUrl(formUrl)} className="w-full h-full" allowFullScreen />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-white/6">
            <Btn variant="outline" onClick={resetForm}>{t("Cancel")}</Btn>
            <Btn onClick={handleSave} disabled={!formTitle.trim()}>
              {editingId ? t('Update Resource') : t('Publish Resource')}
            </Btn>
          </div>
        </div>
      )}

      {/* Resources list */}
      {resources.length === 0 && !showForm ? (
        <div className="text-center py-16 border-2 border-dashed border-white/6 rounded-2xl text-zinc-500">
          <p className="text-4xl mb-3">📖</p>
          <p className="font-bold">{t("No educational resources yet")}</p>
          <p className="text-sm">Click "Add Resource" to share content with your clients.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {resources.map((res, i) => (
            <div
              key={res.id}
              className="bg-zinc-900 border border-white/6 rounded-2xl p-5 hover:border-amber-300 transition-all group animate-slide-up"
              style={{ animationFillMode: t('both'), animationDelay: `${i * 0.05}s` }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center text-lg" style={{
                    background: res.type === 'paragraph' ? '#FFFBEB' : res.type === 'pdf' ? t('#FEF2F2') : t('#EFF6FF'),
                    border: `1px solid ${res.type === 'paragraph' ? '#FDE68A' : res.type === 'pdf' ? t('#FECACA') : t('#BFDBFE')}`,
                  }}>
                    {res.type === 'paragraph' ? '📝' : res.type === 'pdf' ? t('📄') : t('🎬')}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-black text-white">{res.title}</h4>
                    <div className="flex items-center gap-2 mt-1">
                      <Tag color={res.type === 'paragraph' ? 'amber' : res.type === 'pdf' ? t('red') : t('blue')}>
                        {res.type === 'paragraph' ? 'Article' : res.type === 'pdf' ? t('PDF') : t('Video')}
                      </Tag>
                      <Tag color={(res.accessLevel || 'free') === 'pro' ? 'amber' : 'green'}>
                        {(res.accessLevel || 'free') === 'pro' ? t('Pro') : t('Free')}
                      </Tag>
                      <span className="text-xs text-zinc-500">{formatDate(res.date)}</span>
                    </div>
                    {res.type === 'paragraph' && res.content && (
                      <p className="text-xs text-zinc-400 mt-2 line-clamp-2">{res.content.substring(0, 150)}...</p>
                    )}
                    {res.type === 'pdf' && res.fileName && (
                      <p className="text-xs text-zinc-400 mt-2">📎 {res.fileName}</p>
                    )}
                  </div>
                </div>
                <div className="flex gap-1.5 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <Btn variant="outline" size="sm" onClick={() => startEdit(res)}>{t("Edit")}</Btn>
                  <Btn variant="danger" size="sm" onClick={() => handleDelete(res.id)}>✕</Btn>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {resources.length > 0 && (
        <div className="mt-4 text-right">
          <Tag color="slate">{resources.length} resource{resources.length !== 1 ? t('s') : t('')} published</Tag>
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Food Library (Ingredient Database)
// ═══════════════════════════════════════════════════════════════
export function AdminFoodLibraryTab() {
  const { t } = useTranslation();
  const [ingredients, setIngredients] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('All')
  
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  
  // Serving converter state (replaces prompt() dialogs)
  const [showConverter, setShowConverter] = useState(false)
  const [converter, setConverter] = useState({ grams: t('100'), calories: t(''), protein: t(''), carbs: t(''), fat: t('') })

  const defaultForm = {
    name_en: t(''),
    name_ar: t(''),
    brand_name: t(''),
    category: t('Protein'),
    calories: t(''),
    protein: t(''),
    carbs: t(''),
    fat: t(''),
    fiber: t(''),
    sugar: t(''),
    common_score: t('500'),
  }
  const [form, setForm] = useState(defaultForm)

  const CATEGORIES = [
    'Protein', 'Carb', 'Fat', 'Vegetable', 'Fruit', 'Dairy', 'Nut', 'Seed',
    'Dairy Alt', 'Condiment', 'Beverage', 'Supplement', 'Fast Food',
    'Salad', 'Soup', 'Spice/Herb', 'Snack', 'Dish', 'Other'
  ].sort()

  useEffect(() => {
    fetchIngredients()
  }, [])

  async function fetchIngredients() {
    setLoading(true)
    let allData = [];
    let from = 0;
    const PAGE = 1000;
    while (true) {
      const { data, error } = await supabase.from('ingredients').select("*").order('name_en').range(from, from + PAGE - 1);
      if (error) { console.error('Error fetching ingredients:', error); break; }
      if (!data || data.length === 0) break;
      allData = allData.concat(data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    setIngredients(allData);
    setLoading(false)
  }

  function startEdit(ing) {
    setForm({
      name_en: ing.name_en || '',
      name_ar: ing.name_ar || '',
      brand_name: ing.brand_name || '',
      category: ing.category || 'Protein',
      calories: ing.calories?.toString() || '',
      protein: ing.protein?.toString() || '',
      carbs: ing.carbs?.toString() || '',
      fat: ing.fat?.toString() || '',
      fiber: ing.fiber?.toString() || '',
      sugar: ing.sugar?.toString() || '',
      common_score: ing.common_score?.toString() || '500',
    })
    setEditingId(ing.id)
    setShowForm(true)
    setShowConverter(false)
  }

  function resetForm() {
    setForm(defaultForm)
    setEditingId(null)
    setShowForm(false)
    setShowConverter(false)
    setConverter({ grams: t('100'), calories: t(''), protein: t(''), carbs: t(''), fat: t('') })
  }

  async function handleSave() {
    if (!form.name_en.trim() || !form.name_ar.trim()) return alert("English and Arabic Names are required.")
    
    const payload = {
      name_en: form.name_en.trim(),
      name_ar: form.name_ar.trim(),
      brand_name: form.brand_name.trim() || null,
      category: form.category,
      calories: parseFloat(form.calories) || 0,
      protein: parseFloat(form.protein) || 0,
      carbs: parseFloat(form.carbs) || 0,
      fat: parseFloat(form.fat) || 0,
      fiber: parseFloat(form.fiber) || 0,
      sugar: parseFloat(form.sugar) || 0,
      common_score: parseInt(form.common_score) || 500,
    }

    if (editingId) {
      const { error } = await supabase.from('ingredients').update(payload).eq('id', editingId)
      if (error) {
        console.error(error)
        alert("Failed to update ingredient.")
        return
      }
    } else {
      const { error } = await supabase.from('ingredients').insert(payload)
      if (error) {
        console.error(error)
        alert("Failed to add ingredient.")
        return
      }
    }
    await fetchIngredients()
    resetForm()
  }

  async function handleDelete(id) {
    if (!confirm('Delete this ingredient permanently?')) return
    const { error } = await supabase.from('ingredients').delete().eq('id', id)
    if (error) {
      console.error(error)
      alert("Failed to delete")
    } else {
      setIngredients(prev => prev.filter(i => i.id !== id))
    }
  }

  const setF = k => v => setForm(p => ({ ...p, [k]: v }))

  // Inline serving converter — applies values from arbitrary serving size to per-100g
  function applyConverter() {
    const g = parseFloat(converter.grams)
    if (!g || g <= 0) return
    const scale = 100 / g
    setForm(p => ({
      ...p,
      calories: ((parseFloat(converter.calories) || 0) * scale).toFixed(1),
      protein: ((parseFloat(converter.protein) || 0) * scale).toFixed(1),
      carbs: ((parseFloat(converter.carbs) || 0) * scale).toFixed(1),
      fat: ((parseFloat(converter.fat) || 0) * scale).toFixed(1),
    }))
    setShowConverter(false)
    setConverter({ grams: t('100'), calories: t(''), protein: t(''), carbs: t(''), fat: t('') })
  }

  // Fuzzy search matching
  const filtered = ingredients.filter(ing => {
    if (categoryFilter !== 'All' && ing.category !== categoryFilter) return false
    if (search) {
      const q = search.toLowerCase()
      const nameMatch = (ing.name_en || '').toLowerCase().includes(q)
      const arMatch = (ing.name_ar || '').toLowerCase().includes(q)
      const brandMatch = (ing.brand_name || '').toLowerCase().includes(q)
      const catMatch = (ing.category || '').toLowerCase().includes(q)
      if (!nameMatch && !arMatch && !brandMatch && !catMatch) return false
    }
    return true
  }).sort((a, b) => b.common_score - a.common_score)

  // Category stats
  const categoryStats = {}
  ingredients.forEach(ing => {
    categoryStats[ing.category] = (categoryStats[ing.category] || 0) + 1
  })

  return (
    <div>
      {/* Header + Stats */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 border-b border-white/6 pb-6">
        <div>
          <h2 className="text-xl font-black text-white" style={{ fontFamily: "'Outfit',sans-serif" }}>{t("Ingredient Database")}</h2>
          <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest mt-1">
            {ingredients.length} ingredient{ingredients.length !== 1 ? t('s') : t('')} in library
          </p>
        </div>
        <Btn onClick={() => { resetForm(); setShowForm(true) }}>{t("＋ Add Ingredient")}</Btn>
      </div>

      {/* Category Chips — quick stats */}
      {!showForm && ingredients.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-5 animate-fade-in">
          <button
            onClick={() => setCategoryFilter('All')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${categoryFilter === 'All' ? t('border-amber-500 text-slate-900') : t('border-white/6 text-zinc-400 hover:border-amber-300')}`}
            style={categoryFilter === 'All' ? { background: S.amber } : {}}
          >
            All ({ingredients.length})
          </button>
          {CATEGORIES.filter(c => categoryStats[c]).map(c => (
            <button
              key={c}
              onClick={() => setCategoryFilter(c)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${categoryFilter === c ? t('border-amber-500 text-slate-900') : t('border-white/6 text-zinc-400 hover:border-amber-300')}`}
              style={categoryFilter === c ? { background: S.amber } : {}}
            >
              {c} ({categoryStats[c]})
            </button>
          ))}
        </div>
      )}

      {showForm ? (
        <div className="bg-zinc-950 rounded-2xl border border-white/6 p-6 animate-fade-in shadow-xl">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-black text-white">{editingId ? t('Edit Ingredient') : t('New Ingredient')}</h3>
            <button onClick={resetForm} className="text-zinc-500 hover:text-white transition">✕</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-6">
            <div className="col-span-full md:col-span-1">
              <Field label="Food Name (English)" placeholder="e.g. Chicken Breast" value={form.name_en} onChange={setF('name_en')} />
            </div>
            <div className="col-span-full md:col-span-1">
              <Field label="Food Name (Arabic)" placeholder="e.g. صدر الدجاج" value={form.name_ar} onChange={setF('name_ar')} />
            </div>
            <div className="col-span-full md:col-span-1">
              <Field label="Brand Name (Optional)" placeholder="e.g. Tyson" value={form.brand_name} onChange={setF('brand_name')} />
            </div>

            <div className="flex flex-col gap-1.5 col-span-full md:col-span-1">
              <label className="text-[11px] font-bold text-zinc-500 uppercase tracking-widest">{t("Category")}</label>
              <select
                value={form.category}
                onChange={e => setF('category')(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-white/6 bg-zinc-900 text-white text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition"
              >
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="col-span-full">
              <div className="h-px w-full bg-white/6 my-2" />
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] font-bold text-amber-500 uppercase tracking-widest">{t("Macros per 100g")}</label>
                <button 
                  onClick={() => setShowConverter(!showConverter)}
                  className={`text-[10px] font-bold border rounded-lg px-3 py-1 transition-all ${showConverter ? t('text-amber-400 border-amber-400/40 bg-amber-500/10') : t('text-zinc-400 hover:text-white border-white/10')}`}
                >
                  {showConverter ? t('✕ Close Converter') : t('🧮 Convert from Serving')}
                </button>
              </div>
            </div>

            {/* Inline Serving Converter */}
            {showConverter && (
              <div className="col-span-full bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 animate-fade-in">
                <p className="text-xs text-amber-400 font-bold mb-3">
                  📐 Enter macros for any serving size — we'll convert to per 100g automatically
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase">{t("Grams")}</label>
                    <input
                      type="number"
                      value={converter.grams}
                      onChange={e => setConverter(p => ({ ...p, grams: e.target.value }))}
                      className="px-2 py-2 rounded-lg border border-amber-500/30 bg-zinc-900 text-white text-sm font-bold focus:outline-none focus:border-amber-400 text-center"
                      placeholder="100"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase">{t("Calories")}</label>
                    <input
                      type="number"
                      value={converter.calories}
                      onChange={e => setConverter(p => ({ ...p, calories: e.target.value }))}
                      className="px-2 py-2 rounded-lg border border-white/10 bg-zinc-900 text-amber-400 text-sm font-bold focus:outline-none focus:border-amber-400 text-center"
                      placeholder="0"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase">{t("Protein")}</label>
                    <input
                      type="number"
                      value={converter.protein}
                      onChange={e => setConverter(p => ({ ...p, protein: e.target.value }))}
                      className="px-2 py-2 rounded-lg border border-white/10 bg-zinc-900 text-blue-400 text-sm font-bold focus:outline-none focus:border-blue-400 text-center"
                      placeholder="0"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase">{t("Carbs")}</label>
                    <input
                      type="number"
                      value={converter.carbs}
                      onChange={e => setConverter(p => ({ ...p, carbs: e.target.value }))}
                      className="px-2 py-2 rounded-lg border border-white/10 bg-zinc-900 text-green-400 text-sm font-bold focus:outline-none focus:border-green-400 text-center"
                      placeholder="0"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase">{t("Fat")}</label>
                    <input
                      type="number"
                      value={converter.fat}
                      onChange={e => setConverter(p => ({ ...p, fat: e.target.value }))}
                      className="px-2 py-2 rounded-lg border border-white/10 bg-zinc-900 text-red-400 text-sm font-bold focus:outline-none focus:border-red-400 text-center"
                      placeholder="0"
                    />
                  </div>
                </div>
                <Btn size="sm" onClick={applyConverter}>
                  {t("✓ Apply to Per 100g")}
                </Btn>
              </div>
            )}

            <Field label="Calories (kcal)" type="number" value={form.calories} onChange={setF('calories')} mono />
            <Field label="Protein (g)" type="number" value={form.protein} onChange={setF('protein')} mono />
            <Field label="Carbs (g)" type="number" value={form.carbs} onChange={setF('carbs')} mono />
            <Field label="Fat (g)" type="number" value={form.fat} onChange={setF('fat')} mono />
            <Field label="Fiber (g) [Opt]" type="number" value={form.fiber} onChange={setF('fiber')} mono />
            <Field label="Sugar (g) [Opt]" type="number" value={form.sugar} onChange={setF('sugar')} mono />
            <div className="col-span-full pt-3">
              <Field label="Common Score (1-1000)" type="number" value={form.common_score} onChange={setF('common_score')} mono />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-white/6">
            <Btn variant="outline" onClick={resetForm}>{t("Cancel")}</Btn>
            <Btn onClick={handleSave}>{t("Save Ingredient")}</Btn>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col md:flex-row gap-3 mb-6">
            <div className="flex-1">
              <Field placeholder="Search by name, brand, or category..." value={search} onChange={setSearch} />
            </div>
          </div>

          {loading ? (
            <p className="text-zinc-500 text-center py-10 animate-pulse">{t("Loading Database...")}</p>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 border-2 border-dashed border-white/6 rounded-2xl text-zinc-500">
              <p className="text-4xl mb-3">🥩</p>
              <p className="font-bold">{t("No ingredients found")}</p>
              <p className="text-sm">{t("Add custom ingredients to the database.")}</p>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block bg-zinc-950 rounded-2xl border border-white/6 overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-white/5 border-b border-white/6 text-zinc-500">
                      <th className="px-5 py-3 font-bold uppercase tracking-wider text-[10px]">{t("Name (EN / AR)")}</th>
                      <th className="px-5 py-3 font-bold uppercase tracking-wider text-[10px]">{t("Category")}</th>
                      <th className="px-5 py-3 font-bold uppercase tracking-wider text-[10px]">{t("Score")}</th>
                      <th className="px-5 py-3 font-bold uppercase tracking-wider text-[10px]">{t("Macros (per 100g)")}</th>
                      <th className="px-5 py-3 font-bold uppercase tracking-wider text-[10px] text-right">{t("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filtered.map(ing => (
                      <tr key={ing.id} className="hover:bg-white/5 transition-colors group">
                        <td className="px-5 py-3">
                          <p className="font-bold text-white flex items-center flex-wrap gap-1.5">
                            {ing.name_en}
                            <span className="text-zinc-500 text-xs font-normal">({ing.name_ar})</span>
                          </p>
                          {ing.brand_name && <p className="text-xs text-zinc-500">{ing.brand_name}</p>}
                        </td>
                        <td className="px-5 py-3">
                          <Tag color={ing.category === 'Protein' ? 'amber' : ing.category === 'Carbohydrates' ? 'green' : ing.category === 'Fats' ? t('red') : t('slate')}>
                            {ing.category}
                          </Tag>
                        </td>
                        <td className="px-5 py-3">
                          <span className="text-xs font-bold text-zinc-400">★ {ing.common_score || 0}</span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3 text-xs font-medium">
                            <span className="text-amber-400" title="Calories">{ing.calories}kcal</span>
                            <span className="text-blue-400" title="Protein">{ing.protein}P</span>
                            <span className="text-green-400" title="Carbs">{ing.carbs}C</span>
                            <span className="text-red-400" title="Fat">{ing.fat}F</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="flex items-center justify-end gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                            <Btn size="sm" variant="outline" onClick={() => startEdit(ing)}>{t("Edit")}</Btn>
                            <Btn size="sm" variant="danger" onClick={() => handleDelete(ing.id)}>✕</Btn>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile card list */}
              <div className="md:hidden space-y-3">
                {filtered.map(ing => (
                  <div key={ing.id} className="bg-zinc-950 rounded-2xl border border-white/6 p-4 animate-fade-in">
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-white text-sm">
                          {ing.name_en} <span className="text-zinc-500 font-normal">({ing.name_ar})</span>
                        </p>
                        {ing.brand_name && <p className="text-xs text-zinc-500">{ing.brand_name}</p>}
                      </div>
                      <Tag color={ing.category === 'Protein' ? 'amber' : ing.category === 'Carbohydrates' ? 'green' : ing.category === 'Fats' ? t('red') : t('slate')}>
                        {ing.category}
                      </Tag>
                    </div>
                    <div className="grid grid-cols-4 gap-2 mb-3">
                      <div className="text-center bg-white/3 rounded-lg py-1.5 px-1">
                        <p className="text-[10px] text-zinc-500 font-bold">{t("CAL")}</p>
                        <p className="text-xs font-black text-amber-400">{ing.calories}</p>
                      </div>
                      <div className="text-center bg-white/3 rounded-lg py-1.5 px-1">
                        <p className="text-[10px] text-zinc-500 font-bold">{t("PRO")}</p>
                        <p className="text-xs font-black text-blue-400">{ing.protein}g</p>
                      </div>
                      <div className="text-center bg-white/3 rounded-lg py-1.5 px-1">
                        <p className="text-[10px] text-zinc-500 font-bold">{t("CARB")}</p>
                        <p className="text-xs font-black text-green-400">{ing.carbs}g</p>
                      </div>
                      <div className="text-center bg-white/3 rounded-lg py-1.5 px-1">
                        <p className="text-[10px] text-zinc-500 font-bold">{t("FAT")}</p>
                        <p className="text-xs font-black text-red-400">{ing.fat}g</p>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-4 mt-auto">
                      <span className="px-3 py-1.5 rounded-xl text-xs font-bold border border-white/5 flex-1 flex justify-center items-center text-zinc-400">
                        ★ Score {ing.common_score || 0}
                      </span>
                      <Btn size="sm" variant="outline" onClick={() => startEdit(ing)} className="flex-1">{t("Edit")}</Btn>
                      <Btn size="sm" variant="danger" onClick={() => handleDelete(ing.id)}>✕</Btn>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Live Sessions Panel
// ═══════════════════════════════════════════════════════════════
function SessionsPanel({ clients, plans }) {
  const { t } = useTranslation();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState('today'); // 'today' | '7days' | 'all'
  const [selectedSession, setSelectedSession] = useState(null);
  const [sessionLogs, setSessionLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Fetch sessions
  useEffect(() => {
    async function fetchSessions() {
      setLoading(true);
      try {
        let query = supabase.from('training_sessions').select('*').order('started_at', { ascending: false });
        
        if (dateFilter === 'today') {
          const todayStr = new Date().toISOString().split('T')[0];
          query = query.gte('started_at', `${todayStr}T00:00:00`);
        } else if (dateFilter === '7days') {
          const d = new Date();
          d.setDate(d.getDate() - 7);
          query = query.gte('started_at', d.toISOString());
        }
        // 'all' has no filter

        const { data, error } = await query;
        if (error) throw error;
        setSessions(data || []);
      } catch (err) {
        console.error('Error fetching sessions:', err);
      }
      setLoading(false);
    }
    fetchSessions();
  }, [dateFilter]);

  // Real-time subscription for live updates
  useEffect(() => {
    const channel = supabase
      .channel('live_sessions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'training_sessions' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          setSessions(prev => [payload.new, ...prev]);
        } else if (payload.eventType === 'UPDATE') {
          setSessions(prev => prev.map(s => s.id === payload.new.id ? payload.new : s));
        } else if (payload.eventType === 'DELETE') {
          setSessions(prev => prev.filter(s => s.id !== payload.old.id));
        }
      })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, []);

  // Fetch session detail (exercise logs)
  const openSessionDetail = async (session) => {
    setSelectedSession(session);
    setLoadingLogs(true);
    try {
      // Fetch exercise_logs for this client on the session date
      const sessionDate = session.started_at ? session.started_at.split('T')[0] : null;
      if (!sessionDate) { setLoadingLogs(false); return; }
      
      const { data, error } = await supabase
        .from('exercise_logs')
        .select('*')
        .eq('client_id', session.client_id)
        .eq('logged_at', sessionDate)
        .order('created_at', { ascending: true });
      
      if (error) throw error;
      setSessionLogs(data || []);
    } catch (err) {
      console.error('Error fetching session logs:', err);
    }
    setLoadingLogs(false);
  };

  // Group sessions by date
  const groupedSessions = sessions.reduce((acc, s) => {
    const dateStr = s.started_at ? s.started_at.split('T')[0] : 'Unknown';
    if (!acc[dateStr]) acc[dateStr] = [];
    acc[dateStr].push(s);
    return acc;
  }, {});
  const sortedDates = Object.keys(groupedSessions).sort((a, b) => new Date(b) - new Date(a));

  // Helper: get client name
  const getClientName = (clientId) => {
    const client = clients.find(c => c.id === clientId);
    return client?.name || 'Unknown Client';
  };
  const getClient = (clientId) => clients.find(c => c.id === clientId);

  // Helper: format time ago
  const timeAgo = (isoStr) => {
    if (!isoStr) return '';
    const diffMs = Date.now() - new Date(isoStr).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return t('just now');
    if (mins < 60) return `${mins} ${t('min ago')}`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ${t('ago')}`;
    return new Date(isoStr).toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const formatDuration = (secs) => {
    if (!secs) return '--:--';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const formatDateLabel = (dateStr) => {
    const today = new Date().toISOString().split('T')[0];
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    if (dateStr === today) return t('Today');
    if (dateStr === yesterday) return t('Yesterday');
    return new Date(dateStr + 'T12:00:00').toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  };

  // Group logs by exercise_id for detail view
  const groupedLogs = sessionLogs.reduce((acc, log) => {
    if (!acc[log.exercise_id]) acc[log.exercise_id] = [];
    acc[log.exercise_id].push(log);
    return acc;
  }, {});

  // Build exercise name map from the selected session's client plan
  const exerciseNameMap = {};
  if (selectedSession) {
    const clientPlan = plans.find(p => p.id === selectedSession.client_id);
    const trainingData = clientPlan?.training || [];
    trainingData.forEach(block => {
      if (block.days) {
        block.days.forEach(session => {
          (session.exercises || []).forEach(ex => {
            if (ex.id && ex.name) exerciseNameMap[ex.id] = ex.name;
          });
        });
      }
      if (block.exercises) {
        block.exercises.forEach(ex => {
          if (ex.id && ex.name) exerciseNameMap[ex.id] = ex.name;
        });
      }
    });
  }
  const getExerciseName = (exId) => exerciseNameMap[exId] || exId;

  const liveSessions = sessions.filter(s => !s.completed_at);

  // Clients missing today (have a training plan but no session today)
  const todayStr = new Date().toISOString().split('T')[0];
  const clientsWithSessionToday = new Set(
    sessions.filter(s => s.started_at && s.started_at.startsWith(todayStr)).map(s => s.client_id)
  );
  const missingToday = clients.filter(c => {
    const hasPlan = plans.find(p => p.id === c.id);
    const hasTraining = hasPlan?.training && hasPlan.training.length > 0;
    return hasTraining && !clientsWithSessionToday.has(c.id);
  });

  return (
    <div className="space-y-6">
      {/* Stats + Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {/* Live indicator */}
          {liveSessions.length > 0 && (
            <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-sm font-black text-emerald-400">
                {liveSessions.length} {t('Live Now')}
              </span>
            </div>
          )}
          <span className="text-sm text-zinc-500 font-bold">
            {sessions.length} {t('total sessions')}
          </span>
        </div>
        
        {/* Date filter */}
        <div className="flex gap-2">
          {[{ id: 'today', label: t('Today') }, { id: '7days', label: t('7 Days') }, { id: 'all', label: t('All') }].map(f => (
            <button
              key={f.id}
              onClick={() => setDateFilter(f.id)}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${
                dateFilter === f.id
                  ? 'bg-amber-500 text-slate-900 shadow-md'
                  : 'bg-white/5 text-zinc-400 hover:bg-white/10 border border-white/5'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Missing Today Banner */}
      {!loading && dateFilter === 'today' && missingToday.length > 0 && (
        <div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-5 animate-fade-in">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <span className="text-sm">⚠️</span>
            </div>
            <div>
              <h4 className="text-sm font-black text-amber-400 uppercase tracking-widest">{t('Missing Today')}</h4>
              <p className="text-[10px] text-zinc-500 font-bold">{missingToday.length} {t('clients haven\'t trained today')}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {missingToday.map(c => (
              <div key={c.id} className="flex items-center gap-2 bg-black/30 rounded-xl px-3 py-2 border border-white/5">
                <AvatarCircle user={c} size={28} />
                <span className="text-xs font-bold text-zinc-300">{c.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="text-center py-16">
          <p className="text-zinc-500 font-bold animate-pulse">{t('Loading sessions...')}</p>
        </div>
      )}

      {/* Empty state */}
      {!loading && sessions.length === 0 && (
        <div className="text-center py-16 bg-zinc-900 rounded-2xl border border-white/6">
          <p className="text-4xl mb-3">🏋️</p>
          <p className="text-zinc-400 font-bold">{t('No sessions found')}</p>
          <p className="text-zinc-600 text-sm mt-1">{t('Sessions will appear here when clients start workouts')}</p>
        </div>
      )}

      {/* Sessions grouped by date */}
      {sortedDates.map(dateStr => {
        const dateSessions = groupedSessions[dateStr];
        const liveCount = dateSessions.filter(s => !s.completed_at).length;
        return (
          <div key={dateStr} className="space-y-3">
            {/* Date header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-black text-white uppercase tracking-widest">
                  {formatDateLabel(dateStr)}
                </h3>
                <span className="text-[10px] font-bold text-zinc-500 bg-white/5 px-2 py-0.5 rounded-lg">
                  {dateSessions.length} {t('sessions')}
                </span>
                {liveCount > 0 && (
                  <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-lg animate-pulse">
                    {liveCount} {t('live')}
                  </span>
                )}
              </div>
            </div>

            {/* Session cards */}
            <div className="space-y-2">
              {dateSessions.map(session => {
                const isLive = !session.completed_at;
                const client = getClient(session.client_id);
                const elapsedSecs = isLive ? Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000) : session.duration_seconds;
                
                return (
                  <div
                    key={session.id}
                    onClick={() => openSessionDetail(session)}
                    className={`bg-zinc-900 rounded-2xl border p-5 cursor-pointer transition-all hover:bg-white/[0.03] ${
                      isLive
                        ? 'border-emerald-500/30 shadow-lg shadow-emerald-500/5'
                        : 'border-white/6 hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        {/* Avatar */}
                        <AvatarCircle user={client || { name: 'U' }} size={42} />
                        
                        <div>
                          <div className="flex items-center gap-2 mb-0.5">
                            {isLive && (
                              <span className="flex items-center gap-1.5 text-[10px] font-black text-emerald-400 bg-emerald-500/15 px-2 py-0.5 rounded-lg border border-emerald-500/20 uppercase tracking-widest">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                {t('LIVE')}
                              </span>
                            )}
                            {!isLive && (
                              <span className="text-[10px] font-bold text-zinc-500 bg-white/5 px-2 py-0.5 rounded-lg uppercase tracking-widest">
                                ✅ {t('Completed')}
                              </span>
                            )}
                          </div>
                          <p className="font-black text-white text-base">
                            {getClientName(session.client_id)}
                            {session.day_label && (
                              <span className="text-zinc-400 font-medium"> — {session.day_label}</span>
                            )}
                          </p>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            {isLive
                              ? `${t('Started')} ${timeAgo(session.started_at)}`
                              : `${t('Duration:')} ${formatDuration(elapsedSecs)}`
                            }
                            {session.exercises_total > 0 && (
                              <span> · {session.exercises_done || 0}/{session.exercises_total} {t('exercises')}</span>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Right side: duration or live timer */}
                      <div className="text-right">
                        <p className={`text-xl font-black ${
                          isLive ? 'text-emerald-400' : 'text-zinc-300'
                        }`} style={{ fontFamily: "'Outfit', sans-serif" }}>
                          {formatDuration(elapsedSecs)}
                        </p>
                        <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-widest">
                          {isLive ? t('Elapsed') : t('Total')}
                        </p>
                      </div>
                    </div>

                    {/* Progress bar for completed sessions */}
                    {session.exercises_total > 0 && (
                      <div className="mt-3 w-full h-1.5 rounded-full bg-white/5 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${(session.exercises_done / session.exercises_total) * 100}%`,
                            background: isLive ? '#10b981' : (session.exercises_done >= session.exercises_total ? '#10b981' : '#f59e0b')
                          }}
                        />
                      </div>
                    )}

                    {/* Skipped exercises warning */}
                    {session.skipped_exercises && session.skipped_exercises.length > 0 && (
                      <div className="mt-2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20">
                        <span className="text-xs">⚠️</span>
                        <p className="text-[10px] font-bold text-red-400 truncate">
                          {t('Skipped:')} {session.skipped_exercises.join(', ')}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Session Detail Modal */}
      {selectedSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in"
          onClick={() => { setSelectedSession(null); setSessionLogs([]); }}
        >
          <div
            className="w-full max-w-lg bg-zinc-900 border border-white/10 rounded-3xl p-6 shadow-2xl max-h-[85vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between mb-5">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  {!selectedSession.completed_at && (
                    <span className="flex items-center gap-1 text-[10px] font-black text-emerald-400 bg-emerald-500/15 px-2 py-0.5 rounded-lg border border-emerald-500/20 uppercase tracking-widest">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      {t('LIVE')}
                    </span>
                  )}
                  <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                    {selectedSession.started_at ? new Date(selectedSession.started_at).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : ''}
                  </span>
                </div>
                <h3 className="text-xl font-black text-white">
                  {getClientName(selectedSession.client_id)}
                </h3>
                {selectedSession.day_label && (
                  <p className="text-sm text-amber-400 font-bold mt-0.5">{selectedSession.day_label}</p>
                )}
                <div className="flex items-center gap-3 mt-2">
                  <span className="text-xs text-zinc-400">
                    {t('Started:')} {selectedSession.started_at ? new Date(selectedSession.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--'}
                  </span>
                  {selectedSession.completed_at && (
                    <span className="text-xs text-zinc-400">
                      {t('Ended:')} {new Date(selectedSession.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  <span className="text-xs font-bold text-amber-400">
                    {formatDuration(selectedSession.duration_seconds || (selectedSession.started_at ? Math.floor((Date.now() - new Date(selectedSession.started_at).getTime()) / 1000) : 0))}
                  </span>
                </div>
              </div>
              <button
                onClick={() => { setSelectedSession(null); setSessionLogs([]); }}
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-white transition text-lg flex-shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Exercises done stat */}
            {selectedSession.exercises_total > 0 && (
              <div className="bg-black/40 rounded-xl p-3 border border-white/5 mb-4 flex items-center justify-between">
                <span className="text-xs font-black text-zinc-500 uppercase tracking-widest">{t('Completion')}</span>
                <div className="flex items-center gap-3">
                  <div className="w-32 h-2 rounded-full bg-white/5 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(selectedSession.exercises_done / selectedSession.exercises_total) * 100}%`,
                        background: selectedSession.exercises_done >= selectedSession.exercises_total ? '#10b981' : '#f59e0b'
                      }}
                    />
                  </div>
                  <span className="text-sm font-black text-white">
                    {selectedSession.exercises_done || 0}/{selectedSession.exercises_total}
                  </span>
                </div>
              </div>
            )}

            {/* Logged Sets */}
            <div className="flex-1 overflow-y-auto custom-scrollbar">
              {loadingLogs ? (
                <div className="text-center py-10">
                  <p className="text-zinc-500 font-bold animate-pulse">{t('Loading exercise logs...')}</p>
                </div>
              ) : Object.keys(groupedLogs).length === 0 ? (
                <div className="text-center py-10">
                  <p className="text-4xl mb-2">📝</p>
                  <p className="text-zinc-500 font-bold">{t('No sets logged in this session')}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {Object.entries(groupedLogs).map(([exId, logs], idx) => (
                    <div key={exId} className="bg-black/30 rounded-2xl p-4 border border-white/5">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <div
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black"
                            style={{ background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' }}
                          >
                            {idx + 1}
                          </div>
                          <h4 className="text-sm font-black text-white">{getExerciseName(exId)}</h4>
                        </div>
                        <span className="text-[10px] font-bold text-zinc-500 bg-white/5 px-2 py-0.5 rounded-lg">
                          {logs.length} {t('sets')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {logs.map((log, sIdx) => (
                          <div key={log.id || sIdx} className="bg-white/5 rounded-xl px-3 py-2 border border-white/5">
                            <div className="text-[10px] font-black text-zinc-500 mb-0.5">S{sIdx + 1}</div>
                            <div className="text-sm font-black text-white">
                              {log.weight}<span className="text-zinc-500 text-xs">{log.unit || 'kg'}</span>
                              <span className="text-zinc-400 font-medium"> × {log.reps}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

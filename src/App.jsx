import './App.css'
import { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense, Fragment } from 'react'
import { useTranslation } from './translations.jsx';
import { useToast, LoadingView, EmptyState, ErrorBanner, SkeletonCard, useEscape } from './ui.jsx'
import { createPortal } from 'react-dom'
import confetti from 'canvas-confetti'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, ReferenceLine, Cell } from 'recharts'
import logoPremium from './assets/Neon _AT_ Fitness logo design.png'
import { LoginPage } from './Login'
import { SignupPage } from './Signup'
import { supabase } from './supabaseClient'
// Code-split: clients never download the coach dashboard chunk and vice versa
const ClientPortal = lazy(() => import('./clientPortal').then(m => ({ default: m.ClientPortal })))
const AdminDashboard = lazy(() => import('./AdminDashboard').then(m => ({ default: m.AdminDashboard })))
import { syncLastSignInAt } from './authActivity'
import { generateDietPlan } from './deepseekService'
import { hydratePlans, saveDiet, saveTraining, saveDietForClient } from './planStore'
import {
  DAILY_CHECKIN_QUESTIONS,
  DAILY_CHECKIN_NOTES_MAX,
  getYesterdayLocalDateString,
  getLocalDateString,
  formatCheckinDate,
  getCheckinOption,
  getCheckinAnswerTone,
} from './dailyCheckin'
import {
  getPushSupport,
  enablePushNotifications,
  disablePushNotifications,
  claimExistingPushSubscription,
} from './pushNotifications'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

// ═══════════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════════
function uid() {
  return '_' + Math.random().toString(36).slice(2, 9)
}

function getEmbedUrl(url) {
  if (!url || typeof url !== 'string') return null
  const ytMatch = url.match(/(?:(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=))|(?:youtu\.be\/))([^"&?\/\s]{11})/i);
  if (ytMatch)
    return `https://www.youtube.com/embed/${ytMatch[1]}?rel=0&modestbranding=1&color=white`
  const vimeo = url.match(/(?:vimeo\.com\/|player\.vimeo\.com\/video\/)(\d+)/i)
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}?color=d97706`
  
  if (url.includes('youtube.com/embed') || url.includes('player.vimeo.com')) return url
  return null
}

const SYSTEM_TEMPLATE_PLAN_ID = 'system_templates_001'

function normalizeDietLibrary(rawDiet) {
  if (!rawDiet) return { whole_day: [], building_blocks: [] }
  if (rawDiet.whole_day || rawDiet.building_blocks) {
    return {
      whole_day: Array.isArray(rawDiet.whole_day) ? rawDiet.whole_day : [],
      building_blocks: Array.isArray(rawDiet.building_blocks) ? rawDiet.building_blocks : [],
    }
  }
  if (Array.isArray(rawDiet)) {
    const wholeDay = rawDiet.filter(t => t?.time === 'Template' && Array.isArray(t.items))
    const buildingBlocks = rawDiet.filter(t => !(t?.time === 'Template' && Array.isArray(t.items)))
    return { whole_day: wholeDay, building_blocks: buildingBlocks }
  }
  // Legacy weekly object format: treat "everyday" as meal building blocks.
  if (typeof rawDiet === 'object' && Array.isArray(rawDiet.everyday)) {
    return { whole_day: [], building_blocks: rawDiet.everyday }
  }
  return { whole_day: [], building_blocks: [] }
}

function normalizeTrainingLibrary(rawTraining) {
  if (!rawTraining) return { whole_day: [], building_blocks: [], full_splits: [] }
  if (rawTraining.whole_day || rawTraining.building_blocks || rawTraining.full_splits) {
    return {
      whole_day: Array.isArray(rawTraining.whole_day) ? rawTraining.whole_day : [],
      building_blocks: Array.isArray(rawTraining.building_blocks) ? rawTraining.building_blocks : [],
      full_splits: Array.isArray(rawTraining.full_splits) ? rawTraining.full_splits : [],
    }
  }
  if (Array.isArray(rawTraining)) {
    // Backward compatibility: existing templates are treated as whole-day templates.
    return { whole_day: rawTraining, building_blocks: [], full_splits: [] }
  }
  return { whole_day: [], building_blocks: [], full_splits: [] }
}

function buildSystemTemplatePlan(systemRows) {
  const systemMap = Object.fromEntries((systemRows || []).map(row => [row.id, row.data || {}]))
  return {
    id: SYSTEM_TEMPLATE_PLAN_ID,
    diet: normalizeDietLibrary(systemMap.diet_library?.diet),
    training: normalizeTrainingLibrary(systemMap.training_library?.training),
  }
}

function mergeSystemTemplatePlan(prevPlans, systemRows) {
  const nextPlans = (prevPlans || []).filter(plan => plan.id !== SYSTEM_TEMPLATE_PLAN_ID)
  nextPlans.push(buildSystemTemplatePlan(systemRows))
  return nextPlans
}

// ═══════════════════════════════════════════════════════════════
// DESIGN SYSTEM — Premium Dark Mode
// ═══════════════════════════════════════════════════════════════

export const S = {
  bg: '#09090B',
  card: 'rgba(255,255,255,0.03)',
  cardSolid: '#111113',
  dark: '#09090B',
  text: '#FAFAFA',
  muted: '#71717A',
  subtle: '#27272A',
  border: 'rgba(255,255,255,0.06)',
  borderLight: 'rgba(255,255,255,0.1)',
  amber: '#F59E0B',
  amberBg: 'rgba(245,158,11,0.08)',
  amberBdr: 'rgba(245,158,11,0.2)',
  amberGlow: '0 0 20px rgba(245,158,11,0.15)',
  green: '#10B981',
  greenBg: 'rgba(16,185,129,0.08)',
  greenBdr: 'rgba(16,185,129,0.2)',
  red: '#EF4444',
  redBg: 'rgba(239,68,68,0.08)',
  glass: 'rgba(255,255,255,0.03)',
  glassHover: 'rgba(255,255,255,0.06)',
  glassBorder: 'rgba(255,255,255,0.06)',
}

export function Btn({
  children,
  onClick,
  variant = 'primary',
  size = 'md',
  disabled,
  type = 'button',
  full,
  className = '',
}) {
  const { t } = useTranslation();
  const base = `inline-flex items-center justify-center gap-2 font-bold rounded-xl border transition-all duration-150 active:scale-95 select-none`
  const sz = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-6 py-3.5 text-base',
  }[size]
  const styles = {
    primary: {
      className: 'text-black border-transparent hover:brightness-110',
      style: { background: 'linear-gradient(135deg, #F59E0B, #D97706)', boxShadow: '0 4px 20px rgba(245,158,11,0.3)' }
    },
    outline: {
      className: 'bg-transparent text-zinc-300 hover:text-amber-400 hover:border-amber-500/40',
      style: { border: '1px solid rgba(255,255,255,0.1)' }
    },
    ghost: {
      className: 'bg-transparent text-zinc-400 border-transparent hover:bg-zinc-900/5 hover:text-zinc-100',
      style: {}
    },
    dark: {
      className: 'text-white border-transparent hover:bg-zinc-700',
      style: { background: '#18181B' }
    },
    danger: {
      className: 'text-white border-transparent hover:brightness-110',
      style: { background: 'linear-gradient(135deg, #EF4444, #DC2626)', boxShadow: '0 4px 20px rgba(239,68,68,0.25)' }
    },
    green: {
      className: 'text-white border-transparent hover:brightness-110',
      style: { background: 'linear-gradient(135deg, #10B981, #059669)', boxShadow: '0 4px 20px rgba(16,185,129,0.25)' }
    },
  }
  const s = styles[variant] || styles.primary
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${sz} ${s.className} ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${full ? 'w-full' : ''} ${className}`}
      style={s.style}
    >
      {children}
    </button>
  )
}

export function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  mono,
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          style={{ fontFamily: "'Outfit',sans-serif", letterSpacing: '0.08em' }}
          className="text-[11px] font-bold text-zinc-500 uppercase"
        >
          {label}
        </label>
      )}
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="px-4 py-2.5 rounded-xl text-sm text-white placeholder-zinc-600 focus:outline-none transition"
        style={{
          fontFamily: mono ? 'monospace' : "'Outfit',sans-serif",
          background: '#18181B',
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.3)',
        }}
        onFocus={e => { e.target.style.borderColor = 'rgba(245,158,11,0.4)'; e.target.style.boxShadow = '0 0 0 3px rgba(245,158,11,0.1), inset 0 1px 2px rgba(0,0,0,0.3)' }}
        onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.08)'; e.target.style.boxShadow = 'inset 0 1px 2px rgba(0,0,0,0.3)' }}
      />
    </div>
  )
}

export function Tag({ children, color = 'amber', dot }) {
  const { t } = useTranslation();
  const cls = {
    amber: { background: 'rgba(245,158,11,0.1)', color: '#F59E0B', border: '1px solid rgba(245,158,11,0.2)' },
    slate: { background: 'rgba(255,255,255,0.05)', color: '#A1A1AA', border: '1px solid rgba(255,255,255,0.08)' },
    green: { background: 'rgba(16,185,129,0.1)', color: '#10B981', border: '1px solid rgba(16,185,129,0.2)' },
    red: { background: 'rgba(239,68,68,0.1)', color: '#EF4444', border: '1px solid rgba(239,68,68,0.2)' },
    blue: { background: 'rgba(59,130,246,0.1)', color: '#3B82F6', border: '1px solid rgba(59,130,246,0.2)' },
  }[color]
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold"
      style={cls}
    >
      {dot && (
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{ background: cls.color }}
        />
      )}
      {children}
    </span>
  )
}

function Modal({ open, onClose, title, children, wide }) {
  const { t } = useTranslation();
  useEffect(() => {
    if (open) document.body.style.overflow = 'hidden'
    else document.body.style.overflow = ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto animate-fade-in"
      style={{ background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(12px)' }}
      onClick={onClose}
    >
      <div
        className={`relative rounded-2xl w-full mt-12 mb-12 animate-modal-enter ${wide ? 'max-w-3xl' : 'max-w-lg'}`}
        style={{ background: '#111113', border: '1px solid rgba(255,255,255,0.06)', boxShadow: '0 25px 80px rgba(0,0,0,0.6), 0 0 40px rgba(245,158,11,0.05)' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 sm:px-6 py-5" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <h3
            style={{ fontFamily: "'Outfit',sans-serif" }}
            className="text-lg font-black text-white truncate"
          >
            {title}
          </h3>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white transition"
            style={{ background: 'rgba(255,255,255,0.05)' }}
          >
            ✕
          </button>
        </div>
        <div className="px-4 sm:px-6 py-5">{children}</div>
      </div>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Meal Form Modal
// ═══════════════════════════════════════════════════════════════
function MealForm({ open, onClose, initial, onSave }) {
  const { t } = useTranslation();
  const blank = () => ({
    id: uid(),
    time: '',
    name: '',
    macros: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
    notes: '',
    items: [],
  })
  const [f, setF] = useState(blank())
  
  // Ingredient search state
  const [allIngredients, setAllIngredients] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [activeSearchId, setActiveSearchId] = useState(null) // which item is being searched
  const searchRef = useRef(null)

  // Load ingredients on open (paginated to bypass Supabase 1000 row limit)
  useEffect(() => {
    if (open) {
      (async () => {
        let allData = [];
        let from = 0;
        const PAGE = 1000;
        while (true) {
          const { data } = await supabase.from('ingredients').select("*").order('name_en').range(from, from + PAGE - 1);
          if (!data || data.length === 0) break;
          allData = allData.concat(data);
          if (data.length < PAGE) break;
          from += PAGE;
        }
        setAllIngredients(allData);
      })();
    }
  }, [open])

  useEffect(() => {
    setF(initial ? { ...initial } : blank())
    setActiveSearchId(null)
    setSearchQuery('')
  }, [initial, open])

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setActiveSearchId(null)
        setSearchQuery('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const set = k => v => setF(p => ({ ...p, [k]: v }))
  
  // Macro calculation helper
  function calcMacros(ingredient, grams) {
    if (!ingredient || !grams) return { calories: 0, protein: 0, carbs: 0, fat: 0 }
    const g = parseFloat(grams) || 0
    return {
      calories: Math.round((ingredient.calories / 100) * g * 10) / 10,
      protein: Math.round((ingredient.protein / 100) * g * 10) / 10,
      carbs: Math.round((ingredient.carbs / 100) * g * 10) / 10,
      fat: Math.round((ingredient.fat / 100) * g * 10) / 10,
    }
  }
  
  const addItem = () =>
    setF(p => ({
      ...p,
      items: [...p.items, { id: uid(), item: '', grams: '', ingredient_id: null, calories: 0, protein: 0, carbs: 0, fat: 0, custom_swaps: [] }],
    }))
    
  const updItem = (id, updates) =>
    setF(p => ({
      ...p,
      items: p.items.map(it => (it.id === id ? { ...it, ...updates } : it)),
    }))
    
  const delItem = id =>
    setF(p => ({ ...p, items: p.items.filter(it => it.id !== id) }))

  const addSwap = (itemId) => {
    const item = f.items.find(i => i.id === itemId)
    updItem(itemId, {
      custom_swaps: [...(item.custom_swaps || []), { id: uid(), item: '', grams: '', ingredient_id: null }]
    })
  }

  const updSwap = (itemId, swapId, updates) => {
    const item = f.items.find(i => i.id === itemId)
    updItem(itemId, {
      custom_swaps: (item.custom_swaps || []).map(s => s.id === swapId ? { ...s, ...updates } : s)
    })
  }

  const delSwap = (itemId, swapId) => {
    const item = f.items.find(i => i.id === itemId)
    updItem(itemId, {
      custom_swaps: (item.custom_swaps || []).filter(s => s.id !== swapId)
    })
  }

  function selectSwapIngredient(itemId, swapId, ingredient) {
    updSwap(itemId, swapId, {
      ingredient_id: ingredient.id,
      item: ingredient.name_en + (ingredient.brand_name ? ` (${ingredient.brand_name})` : '')
    })
    setActiveSearchId(null)
    setSearchQuery('')
  }

  // Select an ingredient from dropdown
  function selectIngredient(itemId, ingredient) {
    const item = f.items.find(it => it.id === itemId)
    const grams = item?.grams || ''
    const macros = calcMacros(ingredient, grams)
    updItem(itemId, {
      item: ingredient.name_en + (ingredient.brand_name ? ` (${ingredient.brand_name})` : ''),
      ingredient_id: ingredient.id,
      _ingredientData: ingredient, // ephemeral, for local calc
      ...macros,
    })
    setActiveSearchId(null)
    setSearchQuery('')
  }

  // Quick add an ingredient from the "Most Used" panel
  function quickAddIngredient(ingredient) {
    const newItemId = uid()
    setF(p => ({
      ...p,
      items: [...p.items, {
        id: newItemId,
        item: ingredient.name_en + (ingredient.brand_name ? ` (${ingredient.brand_name})` : ''),
        grams: '',
        ingredient_id: ingredient.id,
        _ingredientData: ingredient,
        calories: 0, protein: 0, carbs: 0, fat: 0, custom_swaps: []
      }]
    }))
  }

  // When grams change on a linked item, recalculate
  function handleGramsChange(itemId, gramsVal) {
    const item = f.items.find(it => it.id === itemId)
    if (item?.ingredient_id) {
      const ingData = item._ingredientData || allIngredients.find(i => i.id === item.ingredient_id)
      const macros = calcMacros(ingData, gramsVal)
      updItem(itemId, { grams: gramsVal, ...macros })
    } else {
      updItem(itemId, { grams: gramsVal })
    }
  }

  const searchResults = searchQuery.length >= 1
    ? allIngredients.filter(i => {
        const q = searchQuery.toLowerCase()
        return (i.name_en || '').toLowerCase().includes(q) || (i.name_ar || '').toLowerCase().includes(q) || (i.brand_name || '').toLowerCase().includes(q) || (i.category || '').toLowerCase().includes(q)
      }).slice(0, 8)
    : []

  // Most used foods (verified = true)
  const mostUsed = allIngredients.filter(i => i.verified).slice(0, 15)

  // Calculate meal totals from items
  const mealTotals = f.items.reduce((acc, it) => ({
    calories: acc.calories + (parseFloat(it.calories) || 0),
    protein: acc.protein + (parseFloat(it.protein) || 0),
    carbs: acc.carbs + (parseFloat(it.carbs) || 0),
    fat: acc.fat + (parseFloat(it.fat) || 0),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 })

  const hasLinkedItems = f.items.some(it => it.ingredient_id)

  function handleSave() {
    if (!f.name || !f.time) {
      alert("Please enter a Meal Name and Time before saving.")
      return;
    }
    const finalMeal = { ...f }
    if (hasLinkedItems) {
      finalMeal.calories = Math.round(mealTotals.calories).toString()
      finalMeal.protein = Math.round(mealTotals.protein).toString()
      finalMeal.carbs = Math.round(mealTotals.carbs).toString()
      finalMeal.fat = Math.round(mealTotals.fat).toString()
      finalMeal.macros = `${Math.round(mealTotals.protein)}P | ${Math.round(mealTotals.carbs)}C | ${Math.round(mealTotals.fat)}F`
    } else {
      // For custom meals, ensure protein/carbs/fat are stored as strings
      finalMeal.protein = (finalMeal.protein || '').toString()
      finalMeal.carbs = (finalMeal.carbs || '').toString()
      finalMeal.fat = (finalMeal.fat || '').toString()
      // Auto-build macros text if individual fields are set
      if (finalMeal.protein || finalMeal.carbs || finalMeal.fat) {
        finalMeal.macros = `${finalMeal.protein || 0}P | ${finalMeal.carbs || 0}C | ${finalMeal.fat || 0}F`
      }
    }
    // Strip _ingredientData before saving (ephemeral)
    finalMeal.items = finalMeal.items.map(it => {
      const { _ingredientData, ...rest } = it
      return rest
    })
    onSave(finalMeal)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? 'Edit Meal' : 'Add New Meal'}
      wide
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Time"
            value={f.time}
            onChange={set("time")}
            placeholder="07:30"
          />
          <Field
            label="Meal Name"
            value={f.name}
            onChange={set("name")}
            placeholder="Breakfast"
          />
        </div>

        {/* Auto-calculated macro summary (when items have ingredient links) */}
        {hasLinkedItems && f.items.length > 0 && (
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 animate-fade-in">
            <p className="text-[10px] font-bold text-amber-400 uppercase tracking-widest mb-2">{t("Auto-Calculated Totals")}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="text-center">
                <p className="text-lg font-black text-amber-400">{Math.round(mealTotals.calories)}</p>
                <p className="text-[10px] text-zinc-500 font-bold">{t("KCAL")}</p>
              </div>
              <div className="text-center">
                <p className="text-lg font-black text-blue-400">{Math.round(mealTotals.protein)}g</p>
                <p className="text-[10px] text-zinc-500 font-bold">{t("PROTEIN")}</p>
              </div>
              <div className="text-center">
                <p className="text-lg font-black text-green-400">{Math.round(mealTotals.carbs)}g</p>
                <p className="text-[10px] text-zinc-500 font-bold">{t("CARBS")}</p>
              </div>
              <div className="text-center">
                <p className="text-lg font-black text-red-400">{Math.round(mealTotals.fat)}g</p>
                <p className="text-[10px] text-zinc-500 font-bold">{t("FAT")}</p>
              </div>
            </div>
          </div>
        )}

        {/* Manual macros/calories — show only if no linked items (backward compatible) */}
        {!hasLinkedItems && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field
                label="Protein (g)"
                type="number"
                value={f.protein}
                onChange={set("protein")}
                placeholder="50"
              />
              <Field
                label="Carbs (g)"
                type="number"
                value={f.carbs}
                onChange={set("carbs")}
                placeholder="60"
              />
              <Field
                label="Fat (g)"
                type="number"
                value={f.fat}
                onChange={set("fat")}
                placeholder="15"
              />
            </div>
            <Field
              label="Calories (kcal)"
              type="number"
              value={f.calories}
              onChange={set("calories")}
              placeholder="650"
            />
          </>
        )}

        <Field
          label="Coach Note"
          value={f.notes}
          onChange={set("notes")}
          placeholder="Timing instructions, preparation tips…"
        />

        {/* Food Items with Ingredient Search */}
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <label
              style={{ letterSpacing: '0.08em' }}
              className="text-xs font-bold text-zinc-500 uppercase"
            >
              {t("Ingredients")}
            </label>
            <Btn variant="ghost" size="sm" onClick={addItem}>
              {t("＋ Add Item")}
            </Btn>
          </div>
          {f.items.length === 0 && (
            <div className="text-center py-5 border-2 border-dashed border-white/6 rounded-xl text-zinc-500 text-sm">
              No items yet — use Quick Add below, or click "Add Item" to search.
            </div>
          )}

          {/* Most Used Foods Panel */}
          {mostUsed.length > 0 && (
            <div className="mb-4">
              <p className="text-[10px] font-bold text-amber-500 uppercase tracking-widest mb-2 flex items-center gap-1">
                {t("⭐ Most Used Foods")}
              </p>
              <div className="flex flex-wrap gap-2">
                {mostUsed.map(ing => (
                  <button
                    key={'quick-' + ing.id}
                    onClick={() => quickAddIngredient(ing)}
                    className="px-2.5 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/20 hover:border-amber-500/40 transition rounded-xl text-xs font-bold flex items-center gap-1.5"
                  >
                    <span>＋</span> {ing.name_en || ing.name_ar}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-2" ref={searchRef}>
            {f.items.map(it => (
              <div key={it.id} className="group">
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 flex-shrink-0 rounded-full ${it.ingredient_id ? 'bg-green-400' : 'bg-amber-400'}`} />
                  
                  {/* Name input with search dropdown */}
                  <div className="flex-1 relative">
                    <input
                      value={activeSearchId === it.id ? searchQuery : it.item}
                      onChange={e => {
                        if (activeSearchId !== it.id) setActiveSearchId(it.id)
                        setSearchQuery(e.target.value)
                        // Also update item name for manual entries
                        updItem(it.id, { item: e.target.value, ingredient_id: null, calories: 0, protein: 0, carbs: 0, fat: 0 })
                      }}
                      onFocus={() => {
                        setActiveSearchId(it.id)
                        setSearchQuery(it.item || '')
                      }}
                      placeholder="Search ingredient or type name..."
                      style={{ fontFamily: "'Outfit',sans-serif" }}
                      className="w-full px-3 py-2 rounded-xl border border-white/6 text-sm focus:outline-none focus:border-amber-400 text-white placeholder-zinc-600"
                    />
                    
                    {/* Search dropdown */}
                    {activeSearchId === it.id && searchQuery.length >= 1 && searchResults.length > 0 && (
                      <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-zinc-900 border border-white/10 rounded-xl shadow-2xl max-h-56 overflow-y-auto animate-fade-in">
                        {searchResults.map(ing => (
                          <button
                            key={ing.id}
                            className="w-full text-left px-3 py-2.5 hover:bg-amber-500/10 transition flex items-center justify-between gap-2 border-b border-white/4 last:border-0"
                            onClick={() => selectIngredient(it.id, ing)}
                          >
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-white font-semibold truncate">{ing.name_en || ing.name_ar}</p>
                              <p className="text-[10px] text-zinc-500">{ing.category || ing.brand_name}</p>
                            </div>
                            <div className="flex items-center gap-2 text-[10px] font-bold flex-shrink-0">
                              <span className="text-amber-400">{ing.calories}cal</span>
                              <span className="text-blue-400">{ing.protein}P</span>
                              <span className="text-green-400">{ing.carbs}C</span>
                              <span className="text-red-400">{ing.fat}F</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  
                  {/* Grams input */}
                  <div className="relative w-24 flex-shrink-0">
                    <input
                      type="number"
                      value={it.grams}
                      onChange={e => handleGramsChange(it.id, e.target.value)}
                      placeholder="0"
                      style={{ fontFamily: "'Outfit',sans-serif" }}
                      className="w-full px-3 py-2 pr-8 rounded-xl border border-white/6 text-sm focus:outline-none focus:border-amber-400 text-white font-bold"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-500">
                      g
                    </span>
                  </div>

                  <button
                    onClick={() => delItem(it.id)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-600 hover:bg-red-500/10 hover:text-red-500 transition opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    ✕
                  </button>
                </div>

                {/* Per-item macros (when linked to ingredient DB) */}
                {it.ingredient_id && it.grams && (
                  <div className="flex flex-col gap-2">
                    <div className="ml-4 mt-1 flex items-center gap-3 text-[10px] font-bold animate-fade-in">
                      <span className="text-zinc-600">→</span>
                      <span className="text-amber-400">{it.calories}kcal</span>
                      <span className="text-blue-400">{it.protein}P</span>
                      <span className="text-green-400">{it.carbs}C</span>
                      <span className="text-red-400">{it.fat}F</span>
                    </div>

                    {/* Custom Swaps Section */}
                    <div className="ml-4 pl-3 py-2 border-l-2 border-amber-500/20 bg-amber-500/5 rounded-r-xl">
                      <div className="flex items-center justify-between mb-2 pr-2">
                        <span className="text-[10px] font-bold text-amber-500 uppercase tracking-widest flex items-center gap-1">
                          <span className="text-sm">🔄</span> {t("Custom Swaps")}
                        </span>
                        <button onClick={() => addSwap(it.id)} className="text-[10px] font-bold text-amber-400 hover:text-white bg-amber-500/10 hover:bg-amber-500/20 px-2 py-1 rounded-lg transition">
                          {t("＋ Add Swap")}
                        </button>
                      </div>
                      
                      {(it.custom_swaps || []).map(swap => (
                        <div key={swap.id} className="flex flex-col gap-1 mb-2 bg-black/20 rounded-xl p-2 animate-fade-in border border-white/5">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 relative">
                              <input
                                value={activeSearchId === swap.id ? searchQuery : swap.item}
                                onChange={e => {
                                  if (activeSearchId !== swap.id) setActiveSearchId(swap.id)
                                  setSearchQuery(e.target.value)
                                  updSwap(it.id, swap.id, { item: e.target.value, ingredient_id: null })
                                }}
                                onFocus={() => {
                                  setActiveSearchId(swap.id)
                                  setSearchQuery(swap.item || '')
                                }}
                                placeholder="Search swap ingredient..."
                                style={{ fontFamily: "'Outfit',sans-serif" }}
                                className="w-full px-2 py-1.5 rounded-lg border border-white/4 bg-zinc-900 text-xs focus:outline-none focus:border-amber-400 text-white placeholder-zinc-600"
                              />
                              {activeSearchId === swap.id && searchQuery.length >= 1 && searchResults.length > 0 && (
                                <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-zinc-900 border border-white/10 rounded-xl shadow-2xl max-h-40 overflow-y-auto animate-fade-in">
                                  {searchResults.map(ing => (
                                    <button
                                      key={ing.id}
                                      className="w-full text-left px-3 py-2 hover:bg-amber-500/10 transition flex items-center justify-between gap-2 border-b border-white/4 last:border-0"
                                      onClick={() => selectSwapIngredient(it.id, swap.id, ing)}
                                    >
                                      <p className="text-xs text-white font-semibold truncate">{ing.name_en || ing.name_ar}</p>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            
                            <div className="relative w-20 flex-shrink-0">
                              <input
                                type="number"
                                value={swap.grams}
                                onChange={e => updSwap(it.id, swap.id, { grams: e.target.value })}
                                placeholder="0"
                                className="w-full px-2 py-1.5 pr-6 rounded-lg border border-white/4 bg-zinc-900 text-xs focus:outline-none focus:border-amber-400 text-white font-bold text-center"
                              />
                              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-amber-500">g</span>
                            </div>

                            <button onClick={() => delSwap(it.id, swap.id)} className="w-6 h-6 flex items-center justify-center rounded text-zinc-600 hover:text-red-500 transition">
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2 mt-6 pt-5 border-t border-white/4">
        <Btn variant="outline" onClick={onClose}>
          {t("Cancel")}
        </Btn>
        <Btn onClick={handleSave}>
          {t("Save Meal")}
        </Btn>
      </div>
    </Modal>
  )
}


// ═══════════════════════════════════════════════════════════════
// ADMIN — Exercise Form Modal
// ═══════════════════════════════════════════════════════════════
function ExerciseForm({ open, onClose, initial, onSave, buildingBlocks = [] }) {
  const { t } = useTranslation();
  const blank = () => ({
    id: uid(),
    name: '',
    sets: '',
    reps: '',
    rir: '2',
    restTime: '',
    videoUrl: initial ? (initial.videoUrl || initial.video || initial.url || '') : '',
    notes: '',
    isIndividual: false,
  })
  const [f, setF] = useState(blank())
  const [showLibrary, setShowLibrary] = useState(false)
  const [librarySearch, setLibrarySearch] = useState('')

  useEffect(() => {
    setF(initial ? { ...initial } : blank())
    if (!open) {
       setShowLibrary(false)
       setLibrarySearch('')
    }
  }, [initial, open])
  const set = k => v => setF(p => ({ ...p, [k]: v }))

  const libraryExercises = useMemo(() => {
    if (!buildingBlocks || !buildingBlocks.length) return []
    const all = []
    const seen = new Set()
    buildingBlocks.forEach(tmpl => {
      (tmpl.days || []).forEach(day => {
        (day.exercises || []).forEach(ex => {
           if (ex.name && !seen.has(ex.name.toLowerCase())) {
             seen.add(ex.name.toLowerCase())
             all.push({ ...ex, sourceTemplate: tmpl.name })
           }
        })
      })
    })
    return all.sort((a,b) => a.name.localeCompare(b.name))
  }, [buildingBlocks])

  const filteredLibrary = useMemo(() => {
    if (!librarySearch) return libraryExercises;
    const lower = librarySearch.toLowerCase();
    return libraryExercises.filter(ex => ex.name.toLowerCase().includes(lower));
  }, [libraryExercises, librarySearch])

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide={showLibrary}
      title={
        <div className="flex items-center justify-between w-full pr-8">
          <span>{initial ? 'Edit Exercise' : 'Add Exercise'}</span>
          {libraryExercises.length > 0 && (
             <button
               onClick={() => setShowLibrary(!showLibrary)}
               className={`text-xs px-3 py-1.5 font-bold rounded-lg border transition-all shadow-sm flex items-center gap-2 ${showLibrary ? 'bg-amber-500 text-black border-amber-500' : 'bg-black/40 text-amber-500 border-amber-500/50 hover:bg-amber-500/10'}`}
             >
               {showLibrary ? '✕ Close Library' : '📚 Browse Building Blocks'}
             </button>
          )}
        </div>
      }
    >
      <div className={`flex flex-col md:flex-row gap-6 transition-all duration-300 ${showLibrary ? 'w-full' : ''}`}>
        <div className={`flex-1 space-y-4`}>
          <Field
            label="Exercise Name"
            value={f.name}
            onChange={set("name")}
            placeholder="Barbell Back Squat"
          />
          <div className="grid grid-cols-3 gap-3">
            <Field
              label="Sets"
              type="number"
              value={f.sets}
              onChange={set("sets")}
              placeholder="4"
            />
            <Field
              label="Reps"
              value={f.reps}
              onChange={set("reps")}
              placeholder="8–10"
            />
            <Field
              label="RIR Target"
              type="number"
              value={f.rir}
              onChange={set("rir")}
              placeholder="2"
            />
          </div>
          <div>
            <Field
              label={t("YouTube / Vimeo URL")}
              value={f.videoUrl || f.video || f.url || ''}
              onChange={set("videoUrl")}
              placeholder="https://youtube.com/watch?v=…"
            />
            {(f.videoUrl || f.video || f.url) && getEmbedUrl(f.videoUrl || f.video || f.url) && (
              <div className="mt-2 rounded-xl overflow-hidden border border-emerald-500/30 aspect-video">
                <iframe
                  src={getEmbedUrl(f.videoUrl || f.video || f.url)}
                  className="w-full h-full"
                  allowFullScreen
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                />
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Rest Time (seconds)"
              type="number"
              value={f.restTime || ''}
              onChange={set("restTime")}
              placeholder="60 (optional)"
            />
          </div>
          <Field
            label="Coach Cues / Notes"
            value={f.notes}
            onChange={set("notes")}
            placeholder="Focus on form cues, safety reminders…"
          />
        </div>

        {showLibrary && (
          <div className="md:w-[340px] flex-shrink-0 flex flex-col bg-black/40 rounded-xl border border-amber-500/20 shadow-inner overflow-hidden relative animate-fade-in">
             <div className="p-4 bg-amber-500/10 border-b border-amber-500/20">
                <h4 className="font-black text-amber-400 text-sm uppercase tracking-wider">{t("Building Blocks")}</h4>
                <p className="text-xs text-amber-200/60 mt-1 mb-3 leading-snug">Click an exercise to auto-fill the form.</p>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search library..."
                    value={librarySearch}
                    onChange={(e) => setLibrarySearch(e.target.value)}
                    className="w-full bg-black/60 border border-amber-500/30 rounded-lg px-3 py-2.5 text-sm text-white placeholder-amber-500/50 focus:outline-none focus:border-amber-400 focus:bg-black/80 transition"
                  />
                  {librarySearch && (
                    <button onClick={() => setLibrarySearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-amber-500 hover:text-white transition">✕</button>
                  )}
                </div>
             </div>
             
             <div className="overflow-y-auto p-3 space-y-2 max-h-[60vh] custom-scrollbar">
                {filteredLibrary.length === 0 ? (
                  <div className="text-center py-6 opacity-60 text-xs font-bold italic text-amber-200">No exercises found match your search.</div>
                ) : filteredLibrary.map((ex, i) => (
                   <div 
                     key={i}
                     onClick={() => {
                        setF({ ...f, name: ex.name, sets: ex.sets || '', reps: ex.reps || '', rir: ex.rir || '', restTime: ex.restTime || '', videoUrl: ex.videoUrl || ex.video || ex.url || '', notes: ex.notes || '' })
                     }}
                     className="p-3 bg-white/5 hover:bg-amber-500/10 border border-white/5 hover:border-amber-500/50 rounded-lg cursor-pointer transition-all group shadow-sm"
                   >
                     <div className="font-bold text-white text-sm group-hover:text-amber-400 transition-colors">{ex.name}</div>
                     <div className="flex gap-1.5 mt-2 flex-wrap">
                        {ex.sets && <span className="px-1.5 py-0.5 rounded bg-black/40 text-[10px] text-zinc-300 border border-white/10">{ex.sets} sets</span>}
                        {ex.reps && <span className="px-1.5 py-0.5 rounded bg-black/40 text-[10px] text-zinc-300 border border-white/10">{ex.reps} reps</span>}
                        {ex.rir && <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] text-amber-400 border border-amber-500/20">RIR {ex.rir}</span>}
                     </div>
                     {ex.sourceTemplate && (
                       <div className="text-[9px] text-zinc-500 mt-2 uppercase tracking-widest font-bold">
                         From: {ex.sourceTemplate}
                       </div>
                     )}
                   </div>
                ))}
             </div>
          </div>
        )}
      </div>

      <div className="flex justify-between items-center mt-6 pt-5 border-t border-white/4">
        {/* Individual Difference Toggle */}
        <button
          type="button"
          onClick={() => setF(p => ({ ...p, isIndividual: !p.isIndividual }))}
          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-all ${
            f.isIndividual
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.12)]'
              : 'bg-white/3 border-white/10 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <div className={`w-8 h-4 rounded-full flex items-center transition-all relative ${
            f.isIndividual ? 'bg-emerald-500' : 'bg-zinc-700'
          }`}>
            <div className={`w-3 h-3 rounded-full bg-white absolute transition-all ${
              f.isIndividual ? 'left-[18px]' : 'left-0.5'
            }`} />
          </div>
          <span className="text-xs font-bold uppercase tracking-wider">
            {f.isIndividual ? '⚡ Individual Difference' : 'General Exercise'}
          </span>
        </button>
        <div className="flex gap-2">
          <Btn variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Btn>
          <Btn
            onClick={() => {
              if (!f.name) {
                alert("Please enter an Exercise Name before saving.");
                return;
              }
              onSave(f);
            }}
          >
            {t("Save Exercise")}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Diet Plan Tab
// ═══════════════════════════════════════════════════════════════
export function AdminDietTab({ clientId, clientName, plans, setPlans, isTemplateView, templateMode = 'whole_day' }) {
  const { t } = useTranslation();
  const clientPlan = plans.find(p => p.id === clientId) || { id: clientId, diet: [], training: [] }

  // ═══════ Phase 3: Weekly Day Tabs ═══════
  const DAYS = ['everyday', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const DAY_LABELS = { everyday: 'Every Day', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
  const [activeDay, setActiveDay] = useState('everyday')
  const dietLibraryForCurrentPlan = normalizeDietLibrary(clientPlan.diet)

  // Parse diet data — backward-compatible
  // Legacy: plans.diet is a flat array → treat as "everyday"
  // New:    plans.diet is an object { everyday: [...], mon: [...], tue: [...], ... }
  function getWeeklyDiet() {
    const raw = clientPlan.diet
    if (isTemplateView && templateMode === 'building_blocks') {
      return {
        everyday: dietLibraryForCurrentPlan.building_blocks || [],
        mon: [],
        tue: [],
        wed: [],
        thu: [],
        fri: [],
        sat: [],
        sun: [],
      }
    }
    if (!raw) return { everyday: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
    if (Array.isArray(raw)) {
      // Legacy flat array → put everything under "everyday"
      return { everyday: raw, mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
    }
    // Already weekly object
    return { everyday: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [], ...raw }
  }
  const weeklyDiet = getWeeklyDiet()
  const meals = weeklyDiet[activeDay] || []

  // Helper to persist entire weekly diet object
  async function persistDiet(newWeekly) {
    setPlans(prev => {
      const existing = prev.find(p => p.id === clientId)
      let nextDietPayload = newWeekly

      if (clientId === SYSTEM_TEMPLATE_PLAN_ID && isTemplateView && templateMode === 'building_blocks') {
        const currentLibrary = normalizeDietLibrary(existing?.diet)
        nextDietPayload = { ...currentLibrary, building_blocks: newWeekly.everyday || [] }
      }

      if (existing) {
        return prev.map(p => (p.id === clientId ? { ...p, diet: nextDietPayload } : p))
      }
      return [...prev, { id: clientId, diet: nextDietPayload, training: [] }]
    })
    try {
      if (clientId === SYSTEM_TEMPLATE_PLAN_ID) {
        const currentLibrary = normalizeDietLibrary(clientPlan.diet)
        const nextDietPayload = (isTemplateView && templateMode === 'building_blocks')
          ? { ...currentLibrary, building_blocks: newWeekly.everyday || [] }
          : newWeekly
        const { error } = await supabase
          .from('system')
          .upsert({ id: 'diet_library', data: { diet: nextDietPayload } }, { onConflict: 'id' })
        if (error) throw error
      } else {
        await saveDiet(clientId, newWeekly)
      }
    } catch (err) {
      console.error('Error updating diet:', err)
    }
  }

  const [editMeal, setEditMeal] = useState(null)
  const [showAdd, setShowAdd] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [dietImportMode, setDietImportMode] = useState('replace')
  const [showInsertMealTemplate, setShowInsertMealTemplate] = useState(false)
  const [dbMealTemplates, setDbMealTemplates] = useState([])
  
  // Phase 2: Save as Template State
  const [mealToSaveAsTemplate, setMealToSaveAsTemplate] = useState(null)
  const [templateNameForm, setTemplateNameForm] = useState({ name: '', description: '' })
  const [isSavingTemplate, setIsSavingTemplate] = useState(false)
  
  // Save Full Plan as Template State
  const [showSavePlanModal, setShowSavePlanModal] = useState(false)
  const [planTemplateName, setPlanTemplateName] = useState('')

  // Phase 5: Scale Macros State
  const [showScaleModal, setShowScaleModal] = useState(false)
  const [showAutoGenerateModal, setShowAutoGenerateModal] = useState(false)

  async function saveMeal(m) {
    const list = weeklyDiet[activeDay] || []
    const idx = list.findIndex(x => x.id === m.id)
    const upd = idx >= 0 ? list.map(x => (x.id === m.id ? m : x)) : [...list, m]
    const newWeekly = { ...weeklyDiet, [activeDay]: upd }
    await persistDiet(newWeekly)
    setEditMeal(null)
    setShowAdd(false)
  }

  async function delMeal(id) {
    const list = weeklyDiet[activeDay] || []
    const upd = list.filter(m => m.id !== id)
    const newWeekly = { ...weeklyDiet, [activeDay]: upd }
    await persistDiet(newWeekly)
  }

  // Helpers to Deep Copy with new IDs for Diet import
  const deepId = () => Math.random().toString(36).substring(2, 9)
  const cloneMeal = (m) => ({ ...m, id: deepId(), items: (m.items || []).map(it => ({ ...it, id: deepId() })) })

  async function handleImport(template, mode) {
    let mealsToImport = []
    if (template?.time === 'Template' && Array.isArray(template.items)) {
      mealsToImport = template.items
    } else if (mode === 'append') {
      mealsToImport = [template]
    } else {
      mealsToImport = Array.isArray(template?.items) ? [template] : []
    }

    let newDayMeals
    if (mode === 'append') {
      newDayMeals = [...meals, ...mealsToImport.map(cloneMeal)]
    } else {
      newDayMeals = mealsToImport.map(cloneMeal)
    }

    const newWeekly = { ...weeklyDiet, [activeDay]: newDayMeals }
    await persistDiet(newWeekly)
    setShowImport(false)
  }

  // ═══════ Bulk Apply ═══════
  async function bulkApply(target) {
    // target = 'weekdays' | 'all'
    const source = weeklyDiet[activeDay] || []
    if (source.length === 0) return alert("No meals on this day to copy.")
    const daysToApply = target === 'weekdays' ? ['mon', 'tue', 'wed', 'thu', 'fri'] : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    const newWeekly = { ...weeklyDiet }
    daysToApply.forEach(d => {
      if (d !== activeDay) {
        newWeekly[d] = source.map(m => cloneMeal(m))
      }
    })
    await persistDiet(newWeekly)
    alert(`Meals copied to ${target === 'weekdays' ? 'Mon–Fri' : 'all 7 days'}!`)
  }

  // Load meal templates when modal opens
  useEffect(() => {
    if (showInsertMealTemplate) {
      async function loadMealTemplates() {
        const { data } = await supabase.from('meal_templates').select("*").order('created_at', { ascending: false })
        if (data) setDbMealTemplates(data)
      }
      loadMealTemplates()
    }
  }, [showInsertMealTemplate])

  // Insert a specific meal template into the diet plan
  async function insertMealTemplate(template) {
    const did = () => Math.random().toString(36).substring(2, 9)
    const newMeal = {
      id: did(),
      name: template.name,
      time: '12:00',
      notes: template.description || '',
      items: (template.items || []).map(it => ({ ...it, id: did() })),
      macros: template.macros,
      calories: template.calories
    }
    await saveMeal(newMeal)
    setShowInsertMealTemplate(false)
  }

  // Handle saving the ENTIRE plan as a template (Diet Templates library)
  async function handleSavePlanAsTemplate() {
    if (!planTemplateName.trim() || meals.length === 0) return
    const did = () => Math.random().toString(36).substring(2, 9)
    const planKcal = meals.reduce((acc, m) => acc + (Number(m.calories) || 0), 0)
    const newTemplate = {
      id: did(),
      name: planTemplateName.trim(),
      time: 'Template',
      items: meals.map(m => ({ ...m, id: did(), items: m.items.map(it => ({ ...it, id: did() })) })),
      calories: Math.round(planKcal).toString()
    }
    const systemPlan = plans.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID) || { id: SYSTEM_TEMPLATE_PLAN_ID, diet: { whole_day: [], building_blocks: [] }, training: [] }
    const currentDietLibrary = normalizeDietLibrary(systemPlan.diet)
    const updatedDietLibrary = {
      ...currentDietLibrary,
      whole_day: [...currentDietLibrary.whole_day, newTemplate],
    }

    // Update local state
    setPlans(prev => {
      const existing = prev.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID)
      if (existing) {
        return prev.map(p => (p.id === SYSTEM_TEMPLATE_PLAN_ID ? { ...p, diet: updatedDietLibrary } : p))
      }
      return [...prev, { id: SYSTEM_TEMPLATE_PLAN_ID, diet: updatedDietLibrary, training: [] }]
    })

    // Update Supabase
    try {
      const { error } = await supabase
        .from('system')
        .upsert({ id: 'diet_library', data: { diet: updatedDietLibrary } }, { onConflict: 'id' })
      if (error) throw error
      alert(`Full Diet Plan saved as template: "${newTemplate.name}"\nYou can find it in the Template Library.`)
    } catch (err) {
      console.error('Error saving diet template:', err)
      alert("Error saving plan template.")
    }

    setShowSavePlanModal(false)
    setPlanTemplateName('')
  }

  // Handle saving a specific meal as a new Meal Template
  async function handleSaveAsTemplate() {
    if (!templateNameForm.name.trim()) {
      alert("Please provide a name for the template.")
      return
    }
    
    setIsSavingTemplate(true)
    const { data: userData } = await supabase.auth.getUser()
    
    // Calculate total macros if they don't exist
    const totalCals = mealToSaveAsTemplate.items.reduce((sum, item) => sum + (Number(item.calories) || 0), 0)
    
    const payload = {
      name: templateNameForm.name.trim(),
      description: templateNameForm.description.trim() || null,
      coach_id: userData?.user?.id,
      items: mealToSaveAsTemplate.items,
      macros: mealToSaveAsTemplate.macros,
      calories: mealToSaveAsTemplate.calories || Math.round(totalCals).toString()
    }
    
    try {
      const { error } = await supabase.from('meal_templates').insert(payload)
      if (error) throw error
      alert(`Meal saved as template: "${payload.name}"`)
      setMealToSaveAsTemplate(null)
      setTemplateNameForm({ name: '', description: '' })
    } catch (err) {
      console.error("Failed to save as template:", err)
      alert("Error saving template. Check console.")
    } finally {
      setIsSavingTemplate(false)
    }
  }

  // ═══════ Calculate Total Calories (Matching DietView logic) ═══════
  const mealsToSum = (activeDay === 'everyday') 
    ? meals 
    : [...(weeklyDiet['everyday'] || []), ...meals]

  const dailyTotals = mealsToSum.reduce((acc, meal) => {
    if (meal.items && meal.items.some(it => it.calories)) {
      meal.items.forEach(it => {
        acc.calories += parseFloat(it.calories || 0)
      })
    } else if (meal.protein || meal.carbs || meal.fat) {
      acc.calories += parseFloat(meal.calories || 0)
    } else if (meal.calories) {
      acc.calories += parseFloat(meal.calories || 0)
    }
    return acc
  }, { calories: 0 })

  const totalKcal = Math.round(dailyTotals.calories)

  // Get templates dynamically from memory
  const systemPlan = plans.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID)
  const normalizedDietLibrary = normalizeDietLibrary(systemPlan?.diet)
  const fullDayDietTemplates = normalizedDietLibrary.whole_day
  const dietBuildingBlocks = normalizedDietLibrary.building_blocks
  const dietTemplates = dietImportMode === 'replace' ? fullDayDietTemplates : dietBuildingBlocks

  // Whole-day template builder state (Template Library → Diet → Whole Day)
  const [showWholeDayBuilder, setShowWholeDayBuilder] = useState(false)
  const [wholeDayDraft, setWholeDayDraft] = useState({ id: null, name: '', items: [] })

  function startNewWholeDayTemplate() {
    setWholeDayDraft({ id: null, name: '', items: [] })
    setShowWholeDayBuilder(true)
  }

  function startEditWholeDayTemplate(tpl) {
    setWholeDayDraft({
      id: tpl?.id || null,
      name: tpl?.name || '',
      items: (tpl?.items || []).map(m => cloneMeal(m)),
    })
    setShowWholeDayBuilder(true)
  }

  function addBlockToWholeDay(mealBlock) {
    if (!mealBlock) return
    setWholeDayDraft(prev => ({ ...prev, items: [...(prev.items || []), cloneMeal(mealBlock)] }))
  }

  function removeDraftMeal(mealId) {
    setWholeDayDraft(prev => ({ ...prev, items: (prev.items || []).filter(m => m.id !== mealId) }))
  }

  async function persistDietLibrary(updatedDietLibrary) {
    // Local
    setPlans(prev => prev.map(p => (
      p.id === SYSTEM_TEMPLATE_PLAN_ID ? { ...p, diet: updatedDietLibrary } : p
    )))
    // Remote
    try {
      const { error } = await supabase
        .from('system')
        .upsert({ id: 'diet_library', data: { diet: updatedDietLibrary } }, { onConflict: 'id' })
      if (error) throw error
    } catch (err) {
      console.error('Error saving diet library:', err)
      alert("Failed to save diet template library.")
    }
  }

  async function saveWholeDayDraft() {
    const name = (wholeDayDraft.name || '').trim()
    const items = wholeDayDraft.items || []
    if (!name) return alert("Please name this full-day template.")
    if (items.length === 0) return alert("Add at least 1 meal block.")

    const did = () => Math.random().toString(36).substring(2, 9)
    const calories = items.reduce((acc, m) => acc + (Number(m.calories) || 0), 0)

    const nextTemplate = {
      id: wholeDayDraft.id || did(),
      name,
      time: 'Template',
      items: items.map(m => ({ ...m, id: did(), items: (m.items || []).map(it => ({ ...it, id: did() })) })),
      calories: Math.round(calories).toString(),
    }

    const updatedDietLibrary = {
      ...normalizedDietLibrary,
      whole_day: wholeDayDraft.id
        ? normalizedDietLibrary.whole_day.map(t => (t.id === wholeDayDraft.id ? nextTemplate : t))
        : [...normalizedDietLibrary.whole_day, nextTemplate],
    }

    await persistDietLibrary(updatedDietLibrary)
    setShowWholeDayBuilder(false)
    setWholeDayDraft({ id: null, name: '', items: [] })
  }

  async function deleteWholeDayTemplate(templateId) {
    if (!window.confirm('Delete this full-day diet template?')) return
    const updatedDietLibrary = {
      ...normalizedDietLibrary,
      whole_day: normalizedDietLibrary.whole_day.filter(t => t.id !== templateId),
    }
    await persistDietLibrary(updatedDietLibrary)
  }

  // Count total meals across all days for summary
  const allDaysMealCount = DAYS.reduce((sum, d) => sum + (weeklyDiet[d]?.length || 0), 0)

  if (isTemplateView && templateMode === 'whole_day') {
    return (
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold mb-0.5">Diet Templates</p>
            <h3 className="text-2xl font-black text-white">{clientName}</h3>
            <p className="text-sm text-zinc-400 mt-0.5">{t("Whole-day templates only")}</p>
          </div>
          <Btn onClick={startNewWholeDayTemplate}>{t("＋ New Whole-Day Template")}</Btn>
        </div>

        {fullDayDietTemplates.length === 0 ? (
          <div className="text-center py-16 border-2 border-dashed border-white/6 rounded-2xl text-zinc-500">
            <p className="text-4xl mb-3">🥗</p>
            <p className="font-bold">{t("No full-day diet templates yet")}</p>
            <p className="text-sm">Click "New Whole-Day Template" to build one from meal blocks.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {fullDayDietTemplates.map((template, i) => (
              <div
                key={template.id}
                className="bg-zinc-900 border border-white/6 rounded-2xl p-5 hover:border-amber-300 transition-all animate-slide-up"
                style={{ animationFillMode: 'both', animationDelay: `${i * 0.05}s` }}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h4 className="font-black text-white">{template.name}</h4>
                    <p className="text-xs text-zinc-400 mt-1">
                      {(template.items || []).length} meals · {template.calories || 0} kcal
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Btn variant="outline" size="sm" onClick={() => startEditWholeDayTemplate(template)}>
                      {t("Edit")}
                    </Btn>
                    <Btn variant="danger" size="sm" onClick={() => deleteWholeDayTemplate(template.id)}>
                      {t("Delete")}
                    </Btn>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {showWholeDayBuilder && (
          <Modal open={showWholeDayBuilder} title={wholeDayDraft.id ? 'Edit Whole-Day Template' : 'New Whole-Day Template'} onClose={() => setShowWholeDayBuilder(false)}>
            <div className="space-y-4">
              <Field
                label="Template Name"
                value={wholeDayDraft.name}
                onChange={(v) => setWholeDayDraft(prev => ({ ...prev, name: v }))}
                placeholder="e.g. Cutting Day 1800 kcal"
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Available meal blocks */}
                <div className="bg-zinc-950 rounded-2xl border border-white/6 p-4">
                  <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3">{t("Meal Blocks")}</p>
                  {dietBuildingBlocks.length === 0 ? (
                    <p className="text-sm text-zinc-500">No meal blocks found. Create some in "Building Blocks" first.</p>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {dietBuildingBlocks.map(b => (
                        <div key={b.id} className="flex items-center justify-between gap-3 bg-white/3 border border-white/6 rounded-xl p-3">
                          <div className="min-w-0">
                            <p className="text-sm font-black text-white truncate">{b.name}</p>
                            <p className="text-[10px] text-zinc-500 font-bold mt-0.5 truncate">
                              {b.time} · {(b.items || []).length} items · {b.calories || 0} kcal
                            </p>
                          </div>
                          <Btn size="sm" onClick={() => addBlockToWholeDay(b)}>{t("Add")}</Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Draft day */}
                <div className="bg-zinc-950 rounded-2xl border border-white/6 p-4">
                  <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3">{t("This Whole Day")}</p>
                  {(wholeDayDraft.items || []).length === 0 ? (
                    <p className="text-sm text-zinc-500">{t("Add meal blocks from the left.")}</p>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {(wholeDayDraft.items || []).map((m, idx) => (
                        <div key={m.id} className="flex items-center justify-between gap-3 bg-zinc-900 border border-white/6 rounded-xl p-3">
                          <div className="min-w-0">
                            <p className="text-sm font-black text-white truncate">{idx + 1}. {m.name}</p>
                            <p className="text-[10px] text-zinc-500 font-bold mt-0.5 truncate">
                              {m.time} · {(m.items || []).length} items · {m.calories || 0} kcal
                            </p>
                          </div>
                          <Btn variant="danger" size="sm" onClick={() => removeDraftMeal(m.id)}>{t("Remove")}</Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/6">
                <Btn variant="outline" onClick={() => setShowWholeDayBuilder(false)}>{t("Cancel")}</Btn>
                <Btn onClick={saveWholeDayDraft}>{t("Save Template")}</Btn>
              </div>
            </div>
          </Modal>
        )}
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold mb-0.5">
            {isTemplateView ? 'Diet Template Builder' : 'Weekly Diet Builder'}
          </p>
          <h3 className="text-2xl font-black text-white">{clientName}</h3>
          {totalKcal > 0 && (
            <div className="flex flex-col mt-0.5">
              <p className="text-sm text-zinc-400">
                {activeDay === 'everyday' ? t("Library Total") : `${DAY_LABELS[activeDay]} + ${t("Every Day")}`}:{' '}
                <span className="font-bold text-amber-600">{totalKcal} kcal</span>
              </p>
              {activeDay !== 'everyday' && (weeklyDiet['everyday']?.length > 0) && (
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-tight">
                  ({meals.length} {t("day meals")} + {weeklyDiet['everyday'].length} {t("everyday meals")})
                </p>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
          {!isTemplateView && (
            <>
              {totalKcal > 0 && (
                <Btn variant="outline" className="border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10" onClick={() => setShowScaleModal(true)}>
                  {t("⚖️ Scale Macros")}
                </Btn>
              )}
              {meals.length > 0 && (
                <Btn variant="ghost" className="text-amber-400 hover:bg-amber-500/10" onClick={() => setShowSavePlanModal(true)}>
                  {t("💾 Save Day as Template")}
                </Btn>
              )}
              <Btn variant="outline" onClick={() => setShowImport(true)}>
                {t("📋 Import Full Plan")}
              </Btn>
              <Btn variant="outline" onClick={() => setShowInsertMealTemplate(true)}>
                {t("🍱 Insert Meal Template")}
              </Btn>
              <Btn onClick={() => setShowAutoGenerateModal(true)} className="neon-border-green bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20">
                {t("✨ Auto-Gen Meal")}
              </Btn>
            </>
          )}
          {isTemplateView && templateMode === 'building_blocks' && (
            <>
              <Btn variant="outline" onClick={() => setShowImport(true)}>
                {t("Add Diet Blocks")}
              </Btn>
              <Btn variant="outline" onClick={() => setShowInsertMealTemplate(true)}>
                {t("Add Meal Template")}
              </Btn>
            </>
          )}
          <Btn onClick={() => setShowAdd(true)}>{t("＋ Add Meal")}</Btn>
        </div>
      </div>

      {/* ═══════ Day Tabs ═══════ */}
      {!isTemplateView && (
        <div className="mb-5">
          <div className="flex flex-wrap gap-1.5 p-1.5 bg-black/30 rounded-xl border border-white/5">
            {DAYS.map(d => {
              const dayMeals = weeklyDiet[d] || []
              const isActive = activeDay === d
              return (
                <button
                  key={d}
                  onClick={() => setActiveDay(d)}
                  className={`relative px-3 py-2 rounded-lg text-xs font-bold transition-all ${isActive
                    ? 'text-slate-900 shadow-md'
                    : 'text-zinc-500 hover:text-white hover:bg-white/5'}`}
                  style={isActive ? { background: S.amber } : {}}
                >
                  {DAY_LABELS[d]}
                  {dayMeals.length > 0 && (
                    <span className={`ml-1.5 inline-flex items-center justify-center w-4 h-4 rounded-full text-[9px] font-black ${isActive ? 'bg-black/20 text-slate-900' : 'bg-amber-500/20 text-amber-400'}`}>
                      {dayMeals.length}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {/* Bulk Apply Buttons */}
          {activeDay !== 'everyday' && meals.length > 0 && (
            <div className="flex gap-2 mt-2">
              <button onClick={() => bulkApply('weekdays')} className="text-[10px] font-bold text-zinc-500 hover:text-amber-400 transition px-2 py-1 rounded-lg hover:bg-white/5">
                {t("📋 Copy to Mon–Fri")}
              </button>
              <button onClick={() => bulkApply('all')} className="text-[10px] font-bold text-zinc-500 hover:text-amber-400 transition px-2 py-1 rounded-lg hover:bg-white/5">
                {t("📋 Copy to All Days")}
              </button>
            </div>
          )}
        </div>
      )}

      {meals.length === 0 && (
        <div className="text-center py-16 border-2 border-dashed border-white/6 rounded-2xl text-zinc-500">
          <p className="text-4xl mb-3">🥗</p>
          <p className="font-bold">No meals assigned to {clientName}</p>
          <p className="text-sm">
            {isTemplateView && templateMode === 'building_blocks'
              ? 'Click "Add Meal" or "Add Diet Blocks" to build this template.'
              : 'Click "Add Meal" to build the diet plan.'}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {meals.map((meal, i) => (
          <div
            key={meal.id}
            className="bg-zinc-900 border border-white/6 rounded-2xl p-5 hover:border-amber-300 transition-all group animate-slide-up"
            style={{ animationFillMode: 'both', animationDelay: `${i * 0.05}s` }}
          >
            <div className="flex items-start gap-4">
              {/* Index */}
              <div className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-xl bg-slate-900 text-amber-400 text-xs font-black">
                {i + 1}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <Tag color="amber">{meal.time}</Tag>
                  <h4 className="font-black text-white">{meal.name}</h4>
                  {meal.macros && <Tag color="slate">{meal.macros}</Tag>}
                  {(() => {
                    let displayCals = meal.calories
                    if (!displayCals && meal.items && meal.items.some(it => it.calories)) {
                      const sum = meal.items.reduce((acc, it) => acc + (parseFloat(it.calories) || 0), 0)
                      displayCals = Math.round(sum).toString()
                    }
                    if (displayCals) return <Tag color="slate">{displayCals} kcal</Tag>
                    return null
                  })()}
                </div>
                {/* Items pills */}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {meal.items.map(it => (
                    <span
                      key={it.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/3 border border-white/6 text-xs text-zinc-300"
                    >
                      {it.item}{' '}
                      <span className="font-black text-amber-600">
                        {it.grams}g
                      </span>
                    </span>
                  ))}
                </div>
                {meal.notes && (
                  <p className="text-xs text-zinc-500 mt-2 italic">
                    📋 {meal.notes}
                  </p>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-1.5 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                {!isTemplateView && (
                  <Btn
                    variant="ghost"
                    size="sm"
                    className="text-amber-400 hover:bg-amber-500/10"
                    onClick={() => {
                       setTemplateNameForm({ name: `${meal.name} (Template)`, description: '' })
                       setMealToSaveAsTemplate(meal)
                    }}
                  >
                    {t("💾 Save as Template")}
                  </Btn>
                )}
                <Btn
                  variant="outline"
                  size="sm"
                  onClick={() => setEditMeal(meal)}
                >
                  {t("Edit")}
                </Btn>
                <Btn
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const cloned = { 
                      ...meal, 
                      id: Math.random().toString(36).substring(2, 9), 
                      name: `${meal.name} (Copy)`,
                      items: meal.items.map(it => ({ ...it, id: Math.random().toString(36).substring(2, 9) }))
                    }
                    saveMeal(cloned)
                  }}
                >
                  {t("⎘ Duplicate")}
                </Btn>
                <Btn
                  variant="danger"
                  size="sm"
                  onClick={() => delMeal(meal.id)}
                >
                  ✕
                </Btn>
              </div>
            </div>
          </div>
        ))}
      </div>

      <MealForm
        open={showAdd || !!editMeal}
        onClose={() => {
          setShowAdd(false)
          setEditMeal(null)
        }}
        initial={editMeal}
        onSave={saveMeal}
      />

      {showAutoGenerateModal && (
        <AutoGenerateMealModal
          open={showAutoGenerateModal}
          onClose={() => setShowAutoGenerateModal(false)}
          onConfirm={(generatedMeal) => {
            saveMeal(generatedMeal)
            setShowAutoGenerateModal(false)
          }}
        />
      )}

      {/* Save As Template Modal */}
      {mealToSaveAsTemplate && (
        <Modal 
          open={true} 
          onClose={() => setMealToSaveAsTemplate(null)}
          title="Save Meal as Template"
        >
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              {t("Save")} <strong className="text-white">{mealToSaveAsTemplate.name}</strong> to your Template Library so you can instantly add it to any client's plan later.
            </p>
            <Field 
              label="Template Name" 
              value={templateNameForm.name}
              onChange={(v) => setTemplateNameForm(p => ({ ...p, name: v }))}
              placeholder="e.g., High Protein Breakfast v2"
            />
            <Field 
              label="Description (Optional)" 
              value={templateNameForm.description}
              onChange={(v) => setTemplateNameForm(p => ({ ...p, description: v }))}
              placeholder="e.g., Good for bulking clients..."
            />
            <div className="flex justify-end gap-2 mt-6 pt-5 border-t border-white/4">
              <Btn variant="outline" onClick={() => setMealToSaveAsTemplate(null)}>{t("Cancel")}</Btn>
              <Btn onClick={handleSaveAsTemplate} disabled={isSavingTemplate}>
                {isSavingTemplate ? 'Saving...' : '💾 Save Template'}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* Save Full Plan As Template Modal */}
      {showSavePlanModal && (
        <Modal 
          open={showSavePlanModal} 
          onClose={() => setShowSavePlanModal(false)}
          title="Save Plan as Template"
        >
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              Save this entire day of eating ({meals.length} meals) to your Template Library. You'll be able to import this complete plan for other clients later.
            </p>
            <Field 
              label="Diet Template Name" 
              value={planTemplateName}
              onChange={setPlanTemplateName}
              placeholder="e.g., 2500kcal Cutting Plan"
            />
            <div className="flex justify-end gap-2 mt-6 pt-5 border-t border-white/4">
              <Btn variant="outline" onClick={() => setShowSavePlanModal(false)}>{t("Cancel")}</Btn>
              <Btn onClick={handleSavePlanAsTemplate}>{t("Save Plan Template")}</Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* Insert Meal Template Modal */}
      {showInsertMealTemplate && (
        <Modal open={showInsertMealTemplate} onClose={() => setShowInsertMealTemplate(false)} title="Insert Meal Template">
          {dbMealTemplates.length === 0 ? (
            <div className="text-center py-6 text-zinc-500 text-sm">
              <p>{t("No meal templates found.")}</p>
              <p className="mt-2 text-xs">Use the "Save as Template" button on any existing meal to create one!</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
              {dbMealTemplates.map(tmpl => (
                 <div key={tmpl.id} className="p-4 border border-white/6 rounded-xl bg-white/3 hover:border-amber-400 transition">
                   <div className="flex justify-between items-start gap-4">
                     <div>
                       <h4 className="font-bold text-white mb-1">{tmpl.name}</h4>
                       {tmpl.description && <p className="text-xs text-zinc-500 mb-2">{tmpl.description}</p>}
                       <div className="flex flex-wrap gap-1.5">
                         {tmpl.items?.slice(0, 3).map((it, idx) => (
                           <span key={idx} className="text-[10px] text-zinc-400 bg-black/30 px-2 py-0.5 rounded-md border border-white/5">
                             {it.item} ({it.grams}g)
                           </span>
                         ))}
                         {tmpl.items?.length > 3 && (
                           <span className="text-[10px] text-zinc-500 px-1 py-0.5">+{tmpl.items.length - 3} more</span>
                         )}
                       </div>
                     </div>
                     <div className="flex flex-col items-end gap-2">
                       <Tag color="slate">{Math.round(tmpl.calories || 0)} kcal</Tag>
                       <Btn size="sm" onClick={() => insertMealTemplate(tmpl)}>{t("Insert")}</Btn>
                     </div>
                   </div>
                 </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {/* Import Modal */}
      {showImport && (
        <Modal open={showImport} onClose={() => setShowImport(false)} title="Import Diet Template">
          {dietTemplates.length === 0 ? (
            <div className="text-center py-6 text-zinc-500 text-sm">
              {t("No Diet Templates found in the Library.")}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-2 mb-4 border-b border-white/6 pb-3">
                <button
                  onClick={() => setDietImportMode('replace')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${dietImportMode === 'replace' ? 'bg-amber-500 text-black' : 'bg-white/5 text-zinc-300 hover:bg-white/10'}`}
                >
                  {t("Full Day Replacement")}
                </button>
                <button
                  onClick={() => setDietImportMode('append')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${dietImportMode === 'append' ? 'bg-amber-500 text-black' : 'bg-white/5 text-zinc-300 hover:bg-white/10'}`}
                >
                  {t("Building Blocks")}
                </button>
              </div>
              <p className="text-sm text-zinc-400 mb-1">
                {dietImportMode === 'replace'
                  ? `Select a template to replace all meals in ${DAY_LABELS[activeDay]} for ${clientName}.`
                  : `Select a template to add its meals to ${DAY_LABELS[activeDay]} for ${clientName}.`}
              </p>
              {dietTemplates.map(t => (
                 <div
                   key={t.id}
                   className="p-4 border border-white/6 rounded-xl bg-white/3 hover:border-amber-400 transition cursor-pointer"
                   onClick={() => handleImport(t, dietImportMode)}
                 >
                   <div className="flex justify-between items-center">
                     <h4 className="font-bold text-white">{t.name} <span className="text-xs text-zinc-500 font-normal">({t.items?.length || 0} items)</span></h4>
                     <Tag color="slate">{t.calories || 0} kcal</Tag>
                   </div>
                 </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {showScaleModal && (
        <MacroScaleModal
          open={showScaleModal}
          currentCalories={totalKcal}
          onClose={() => setShowScaleModal(false)}
          onConfirmScale={async (scaleFactor) => {
            const scaledWeekly = {}
            Object.keys(weeklyDiet).forEach(day => {
              if (Array.isArray(weeklyDiet[day])) {
                scaledWeekly[day] = weeklyDiet[day].map(meal => {
                  const totalCals = (meal.items || []).reduce((sum, item) => sum + (parseFloat(item.calories) || 0), 0)
                  const baseCals = totalCals || parseFloat(meal.calories) || 0
                  if (baseCals <= 0) return meal
                  
                  return {
                    ...meal,
                    calories: meal.calories ? Math.round(parseFloat(meal.calories) * scaleFactor).toString() : meal.calories,
                    items: (meal.items || []).map(it => ({
                      ...it,
                      grams: it.grams ? Math.round(parseFloat(it.grams) * scaleFactor).toString() : it.grams,
                      calories: it.calories ? (parseFloat(it.calories) * scaleFactor).toFixed(1) : it.calories,
                      protein: it.protein ? (parseFloat(it.protein) * scaleFactor).toFixed(1) : it.protein,
                      carbs: it.carbs ? (parseFloat(it.carbs) * scaleFactor).toFixed(1) : it.carbs,
                      fat: it.fat ? (parseFloat(it.fat) * scaleFactor).toFixed(1) : it.fat,
                    }))
                  }
                })
              } else {
                scaledWeekly[day] = weeklyDiet[day]
              }
            })
            await persistDiet(scaledWeekly)
            setShowScaleModal(false)
          }}
        />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ADMIN — Training Plan Tab
// ═══════════════════════════════════════════════════════════════
const SESSION_TYPES = [
  { id: 'main_session', label: 'Main Session', colorClass: 'bg-zinc-900 border border-zinc-500 shadow-[0_0_15px_rgba(113,113,122,0.3)] text-zinc-300' },
  { id: 'dynamic_stretches', label: 'Dynamic Stretches', colorClass: 'bg-green-900/40 border border-green-500 shadow-[0_0_15px_rgba(34,197,94,0.3)] text-green-400' },
  { id: 'static_stretches', label: 'Static Stretches', colorClass: 'bg-cyan-900/40 border border-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.3)] text-cyan-400' },
  { id: 'mobility', label: 'Mobility', colorClass: 'bg-orange-900/40 border border-orange-500 shadow-[0_0_15px_rgba(249,115,22,0.3)] text-orange-400' },
  { id: 'flexibility', label: 'Flexibility', colorClass: 'bg-blue-900/40 border border-blue-600 shadow-[0_0_15px_rgba(37,99,235,0.3)] text-blue-400' },
]

const WEEK_DEF = [
  { id: 'sat', full: 'Saturday' },
  { id: 'sun', full: 'Sunday' },
  { id: 'mon', full: 'Monday' },
  { id: 'tue', full: 'Tuesday' },
  { id: 'wed', full: 'Wednesday' },
  { id: 'thu', full: 'Thursday' },
  { id: 'fri', full: 'Friday' }
]

const W1_DEF = WEEK_DEF.map(d => ({ ...d, id: `w1_${d.id}`, full: `W1 ${d.full}` }))
const W2_DEF = WEEK_DEF.map(d => ({ ...d, id: `w2_${d.id}`, full: `W2 ${d.full}` }))

// ═══════════════════════════════════════════════════════════════
// ADMIN — Training Progress View
// ═══════════════════════════════════════════════════════════════
export function TrainingProgressView({ clientId, clientPlan }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true)
  const [chartData, setChartData] = useState([])

  // Build day tabs from actual training blocks (always sequential Day 1, Day 2, ...)
  const dayTabs = useMemo(() => {
    const training = clientPlan?.training || []
    const blocks = training.filter(b => b.isBlock && (b.days || []).length > 0)
    if (blocks.length === 0) return []
    return blocks.map((block, idx) => ({
      id: block.dayOfWeek || block.id,
      label: `Day ${idx + 1}`,
      name: block.name || `Day ${idx + 1}`,
      exercises: (block.days || []).flatMap(session => session.exercises || [])
    }))
  }, [clientPlan])

  const [selectedDayIdx, setSelectedDayIdx] = useState(0)
  const activeTab = dayTabs[selectedDayIdx] || null

  // Fetch all exercise logs for the active tab's exercises
  useEffect(() => {
    async function fetchProgress() {
      if (!clientId || !activeTab || activeTab.exercises.length === 0) {
        setChartData([])
        setLoading(false)
        return
      }
      setLoading(true)
      try {
        const exIds = activeTab.exercises.map(ex => ex.id)
        const { data: logs, error } = await supabase
          .from('exercise_logs')
          .select("*")
          .eq('client_id', clientId)
          .in('exercise_id', exIds)
          .order('logged_at', { ascending: true })
        if (error) throw error

        // Group by exercise_id then date then max weight
        const exGroups = {}
        activeTab.exercises.forEach(ex => { exGroups[ex.id] = { name: ex.name, dates: {} } })

        ;(logs || []).forEach(log => {
          if (!exGroups[log.exercise_id] || !log.logged_at) return
          const dateStr = log.logged_at.split('T')[0]
          if (!exGroups[log.exercise_id].dates[dateStr]) {
            exGroups[log.exercise_id].dates[dateStr] = { weight: log.weight, reps: log.reps }
          } else {
            if (log.weight > exGroups[log.exercise_id].dates[dateStr].weight) {
              exGroups[log.exercise_id].dates[dateStr] = { weight: log.weight, reps: log.reps }
            }
          }
        })

        // Format for Recharts
        const finalChartData = []
        for (const [exId, group] of Object.entries(exGroups)) {
          const dates = Object.keys(group.dates).sort((a, b) => new Date(a) - new Date(b))
          if (dates.length > 0) {
            const dataPoints = dates.map(d => ({
              date: new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric' }),
              weight: group.dates[d].weight,
              reps: group.dates[d].reps
            }))
            const firstW = dataPoints[0].weight
            const lastW = dataPoints[dataPoints.length - 1].weight
            const progressPct = firstW > 0 ? Math.round(((lastW - firstW) / firstW) * 100) : 0
            const maxWeight = Math.max(...dataPoints.map(d => d.weight))
            finalChartData.push({
              exerciseName: group.name,
              data: dataPoints,
              sessions: dates.length,
              maxWeight,
              progressPct
            })
          }
        }
        setChartData(finalChartData)
      } catch (err) {
        console.error('Error fetching progress:', err)
      }
      setLoading(false)
    }
    fetchProgress()
  }, [clientId, activeTab])

  if (dayTabs.length === 0) {
    return (
      <div className="py-16 text-center animate-fade-in">
        <span className="text-4xl block mb-3">📋</span>
        <p className="text-zinc-500 font-bold">{t("No training days configured yet.")}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Day Tabs */}
      <div className="flex gap-2 mb-4 overflow-x-auto pb-2 scrollbar-hide">
        {dayTabs.map((tab, idx) => (
          <button
            key={tab.id}
            onClick={() => setSelectedDayIdx(idx)}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex flex-col items-center gap-0.5 min-w-[72px] ${
              selectedDayIdx === idx
                ? 'bg-amber-500 text-slate-900 shadow-md shadow-amber-500/20'
                : 'bg-white/5 text-zinc-400 hover:bg-white/10 border border-white/5'
            }`}
          >
            <span className="text-[10px] uppercase tracking-widest opacity-70">{tab.label}</span>
            <span className="text-xs font-black truncate max-w-[80px]">{tab.name}</span>
          </button>
        ))}
      </div>

      {/* Summary stats */}
      {!loading && chartData.length > 0 && (
        <div className="grid grid-cols-3 gap-3 mb-2">
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-center">
            <p className="text-[10px] text-amber-400 font-black uppercase tracking-widest mb-1">{t("Exercises")}</p>
            <p className="text-xl font-black text-white">{chartData.length}</p>
          </div>
          <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3 text-center">
            <p className="text-[10px] text-emerald-400 font-black uppercase tracking-widest mb-1">{t("Best Gain")}</p>
            <p className="text-xl font-black text-white">
              {(() => { const best = Math.max(...chartData.map(c => c.progressPct)); return best > 0 ? `+${best}%` : `${best}%`; })()}
            </p>
          </div>
          <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-xl p-3 text-center">
            <p className="text-[10px] text-indigo-400 font-black uppercase tracking-widest mb-1">{t("Sessions")}</p>
            <p className="text-xl font-black text-white">{Math.max(...chartData.map(c => c.sessions))}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-zinc-500 animate-pulse font-bold tracking-widest uppercase text-xs">{t("Loading performance data...")}</div>
      ) : chartData.length === 0 ? (
        <div className="py-12 text-center text-zinc-600 font-bold bg-white/5 rounded-2xl border border-white/5">
          <p className="text-3xl mb-2">📉</p>
          <p>{t("No logged sets found for")} <span className="text-amber-400">{activeTab?.name}</span>.</p>
          <p className="text-xs mt-1 text-zinc-600">{t("Start a session to begin tracking progress.")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {chartData.map((chart, idx) => (
             <div key={idx} className="bg-zinc-900 rounded-2xl border border-white/6 p-5 hover:border-amber-500/30 transition-colors">
               <div className="flex items-center justify-between mb-3">
                 <h4 className="text-sm font-black text-amber-500">{chart.exerciseName}</h4>
                 <div className="flex items-center gap-2">
                   <span className="text-[10px] font-bold text-zinc-500 bg-white/5 px-2 py-0.5 rounded">
                     {chart.sessions} {t("sessions")}
                   </span>
                   {chart.progressPct !== 0 && (
                     <span className={`text-[10px] font-black px-2 py-0.5 rounded ${chart.progressPct > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>
                       {chart.progressPct > 0 ? '+' : ''}{chart.progressPct}%
                     </span>
                   )}
                 </div>
               </div>
               <div className="flex items-center gap-3 mb-3">
                 <div className="text-center">
                   <p className="text-lg font-black text-white">{chart.maxWeight}<span className="text-xs text-zinc-500">kg</span></p>
                   <p className="text-[9px] text-zinc-500 uppercase tracking-widest font-bold">{t("PR")}</p>
                 </div>
               </div>
               <div className="h-48">
                 <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chart.data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="date" stroke="#71717A" fontSize={10} tickMargin={8} />
                      <YAxis stroke="#71717A" fontSize={10} width={35} tickFormatter={(val) => Math.round(val)} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#18181B', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', fontSize: '12px' }}
                        formatter={(value, name, props) => [`${value} kg (${props.payload.reps} reps)`, 'Best Set']}
                      />
                      <Line type="monotone" dataKey="weight" stroke="#F59E0B" strokeWidth={3} dot={{ r: 4, fill: '#F59E0B', strokeWidth: 0 }} activeDot={{ r: 6, fill: '#D97706', stroke: 'none' }} />
                    </LineChart>
                 </ResponsiveContainer>
               </div>
             </div>
          ))}
        </div>
      )}
    </div>
  )
}


// ═══════════════════════════════════════════════════════════════
function SortableExercise({ ex, index, t, setChartEx, setEditEx, setShowAddForSplit, delEx, sessionId, isReorderingExercises }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: ex.id });
  
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 'auto',
    opacity: isDragging ? 0.9 : 1,
    boxShadow: isDragging ? '0 12px 24px rgba(0, 0, 0, 0.3)' : 'none',
    scale: isDragging ? '1.02' : '1',
    position: 'relative',
    animationFillMode: 'both',
    animationDelay: isDragging ? '0s' : `${index * 0.05}s`
  };

  return (
    <div ref={setNodeRef} style={style} className={`border rounded-2xl p-5 hover:border-amber-300 transition-all group ${
      !isDragging && !isReorderingExercises ? 'animate-slide-up' : ''
    } ${
      ex.isIndividual
        ? 'bg-emerald-500/5 border-l-4 border-emerald-500/50 border-t border-r border-b border-white/6 shadow-[0_0_12px_rgba(16,185,129,0.06)]'
        : 'bg-zinc-900/90 border-white/6'
    }`}>
      <div className="flex items-center gap-4">
        {isReorderingExercises ? (
          <div className="cursor-grab active:cursor-grabbing text-white/50 hover:text-white p-2 rounded-md transition flex-shrink-0" {...attributes} {...listeners}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8h16M4 16h16" /></svg>
          </div>
        ) : (
          <div className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-xl bg-black/50 text-white text-xs font-black">{index + 1}</div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <h4 className="font-black text-white">{ex.name}</h4>
            {ex.isIndividual && (
              <span className="text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">⚡ Individual</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Tag color="slate">{ex.sets} sets</Tag>
            <Tag color="slate">{ex.reps} reps</Tag>
            <Tag color="amber">RIR {ex.rir}</Tag>
            {ex.videoUrl && <Tag color="green" dot>{t("Video attached")}</Tag>}
            <button onClick={(e) => { e.stopPropagation(); setChartEx(ex); }} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-xs font-bold bg-indigo-50/10 text-indigo-300 border-indigo-500/30 transition hover:bg-indigo-500/20">
              {t("📈 Progression")}
            </button>
          </div>
          {ex.notes && <p className="text-xs text-zinc-400 mt-1.5 italic">📋 {ex.notes}</p>}
        </div>
        {!isReorderingExercises && (
          <div className="flex gap-1.5 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
            <Btn variant="outline" size="sm" onClick={() => { setEditEx({ ...ex, splitId: sessionId }); setShowAddForSplit(sessionId) }}>{t("Edit")}</Btn>
            <Btn variant="danger" size="sm" onClick={() => delEx(sessionId, ex.id)}>✕</Btn>
          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
function SortableSession({ 
  id,
  session, 
  parentBlock, 
  isReorderingMode,
  updateSessionType,
  deleteSession,
  setChartEx,
  setShowAddForSplit,
  setEditEx,
  delEx,
  handleExDragEnd,
  t
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const typeDef = SESSION_TYPES.find(st => st.id === session.sessionType) || SESSION_TYPES[0]
  
  const [isReorderingExercises, setIsReorderingExercises] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 'auto',
    opacity: isDragging ? 0.9 : 1,
    boxShadow: isDragging ? '0 12px 24px rgba(0, 0, 0, 0.3)' : 'none',
    scale: isDragging ? '1.02' : '1',
    position: 'relative',
  };

  return (
    <div ref={setNodeRef} style={style} className={`rounded-xl overflow-hidden mt-4 shadow-sm transition-all duration-300 ${typeDef.colorClass} ${!isDragging && !isReorderingMode ? 'animate-slide-up' : ''}`}>
      <div className="bg-black/20 px-4 py-3 border-b border-black/20 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 w-full">
           {isReorderingMode && (
             <div className="cursor-grab active:cursor-grabbing text-white/50 hover:text-white p-1 rounded-md transition" {...attributes} {...listeners}>
               <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8h16M4 16h16" /></svg>
             </div>
           )}
           <span className="text-xl">⚡</span>
           <h4 className="text-lg font-black uppercase tracking-wider">{typeDef.label}</h4>
        </div>
        
        {!isReorderingMode && (
          <div className="flex flex-wrap items-center gap-2">
            {(session.exercises || []).length > 1 && (
              <button 
                onClick={() => setIsReorderingExercises(!isReorderingExercises)}
                className={`whitespace-nowrap px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                  isReorderingExercises 
                    ? 'bg-amber-500 text-slate-900 shadow-md ring-2 ring-amber-500/50' 
                    : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10 border border-white/5'
                }`}
              >
                {isReorderingExercises ? 'Done Reordering' : 'Reorder Exercises'}
              </button>
            )}
            <select className="bg-black/40 border border-white/10 text-xs font-bold rounded-lg px-2 py-1.5 focus:border-amber-500 focus:outline-none text-white" value={session.sessionType || 'main_session'} onChange={e => updateSessionType(parentBlock.id, session.id, e.target.value)}>
              {SESSION_TYPES.map(st => {
                 const isUsedByOther = parentBlock.days.some(d => d.id !== session.id && d.sessionType === st.id)
                 return <option key={st.id} value={st.id} disabled={isUsedByOther}>{st.label} {isUsedByOther ? '(In Use)' : ''}</option>
              })}
            </select>
            <button onClick={() => deleteSession(parentBlock.id, session.id)} className="text-white/50 hover:text-red-400 transition p-1 ml-2">✕</button>
          </div>
        )}
      </div>

      <div className={`p-3 bg-black/10 space-y-2 transition-all duration-300 ease-in-out ${isReorderingMode ? 'opacity-40 scale-[0.98] pointer-events-none grayscale-[50%]' : 'opacity-100 scale-100'}`}>
        {(!session.exercises || session.exercises.length === 0) && (
           <div className="text-center py-6 opacity-60 text-sm font-bold italic text-white">{t("No exercises in this session.")}</div>
        )}
        {session.exercises && session.exercises.length > 0 && (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleExDragEnd}>
            <SortableContext items={session.exercises.map(e => e.id)} strategy={verticalListSortingStrategy}>
              {session.exercises.map((ex, i) => (
                <SortableExercise 
                  key={ex.id}
                  ex={ex}
                  index={i}
                  t={t}
                  setChartEx={setChartEx}
                  setEditEx={setEditEx}
                  setShowAddForSplit={setShowAddForSplit}
                  delEx={delEx}
                  sessionId={session.id}
                  isReorderingExercises={isReorderingExercises}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
        <button onClick={() => setShowAddForSplit(session.id)} className="w-full mt-2 py-3 border-2 border-dashed border-white/20 rounded-xl text-white/50 font-bold hover:border-white/50 hover:text-white hover:bg-white/5 transition">
          ＋ Add Exercise to {typeDef.label}
        </button>
      </div>
    </div>
  )
}

export function AdminTrainingTab({ clientId, clientName, plans, setPlans, isTemplateView, templateMode = 'whole_day' }) {
  const { t } = useTranslation();
  const [viewMode, setViewMode] = useState('plan') // 'plan' or 'progress'
  const clientPlan = plans.find(p => p.id === clientId) || { id: clientId, diet: [], training: [] }
  const trainingLibraryForCurrentPlan = normalizeTrainingLibrary(clientPlan.training)
  let rawSplits = (isTemplateView && clientId === SYSTEM_TEMPLATE_PLAN_ID)
    ? (trainingLibraryForCurrentPlan[templateMode] || [])
    : (clientPlan.training || [])
  
  const is14Day = rawSplits.length > 7 && rawSplits.some(s => s.dayOfWeek?.startsWith('w1_') || s.dayOfWeek?.startsWith('w2_'))
  const isDayBased = rawSplits.some(s => s.dayOfWeek?.startsWith('day'))
  const detectedDayCount = isDayBased ? rawSplits.filter(s => s.dayOfWeek?.startsWith('day')).length : 0
  const [splitMode, setSplitMode] = useState(isDayBased ? 'days' : (is14Day ? '14day' : '7day')) // '7day' | '14day' | 'days'
  const [dayCount, setDayCount] = useState(detectedDayCount > 0 ? detectedDayCount : 4)
  const cycleLength = splitMode === '14day' ? 14 : 7

  // Build DAY_DEFS for day-based mode
  const DAY_DEFS = useMemo(() => {
    return Array.from({ length: dayCount }, (_, i) => ({
      id: `day${i + 1}`,
      full: `Day ${i + 1}`
    }))
  }, [dayCount])

  const ACTIVE_DEFS = useMemo(() => {
    if (splitMode === 'days') return DAY_DEFS
    return cycleLength === 14 ? [...W1_DEF, ...W2_DEF] : WEEK_DEF
  }, [splitMode, cycleLength, DAY_DEFS]);

  const isValidWeek = splitMode === 'days'
    ? rawSplits.length === DAY_DEFS.length && DAY_DEFS.every((dd, i) => rawSplits[i]?.dayOfWeek === dd.id && rawSplits[i]?.isBlock)
    : rawSplits.length === ACTIVE_DEFS.length && ACTIVE_DEFS.every((wd, i) => rawSplits[i]?.dayOfWeek === wd.id && rawSplits[i]?.isBlock)
  const [splits, setLocalSplits] = useState([])

  useEffect(() => {
    if (isValidWeek) {
      setLocalSplits(rawSplits)
    } else if (clientId !== SYSTEM_TEMPLATE_PLAN_ID) {
      const defs = splitMode === 'days' ? DAY_DEFS : ACTIVE_DEFS
      const defaultWeek = defs.map(wd => {
        const existing = rawSplits.find(s => s.dayOfWeek === wd.id && s.isBlock)
        return existing || {
          id: `block_${wd.id}_${Math.random().toString(36).substring(2,7)}`,
          name: wd.full,
          isBlock: true,
          dayOfWeek: wd.id,
          days: [] 
        }
      })
      setLocalSplits(defaultWeek)
      // Save initialization silently
      updateSplitsDb(defaultWeek)
    } else {
      setLocalSplits(rawSplits)
    }
  }, [clientId, isValidWeek, rawSplits, ACTIVE_DEFS, DAY_DEFS, splitMode])

  const [editEx, setEditEx] = useState(null)
  const [showAddForSplit, setShowAddForSplit] = useState(null)
  const [chartEx, setChartEx] = useState(null)
  const [showImport, setShowImport] = useState(false)
  const [trainingImportMode, setTrainingImportMode] = useState('replace')
  const [importSearch, setImportSearch] = useState('')
  const [importSelection, setImportSelection] = useState(null)
  const [showSwapDays, setShowSwapDays] = useState(false)
  const [swapFrom, setSwapFrom] = useState(null) // dayOfWeek id
  const [swapTo, setSwapTo] = useState(null)     // dayOfWeek id
  const [pendingSplitSwitch, setPendingSplitSwitch] = useState(null) // '7day' | '14day' | 'days' | null

  function executeSplitSwitch(targetMode) {
    setPendingSplitSwitch(null)
    if (targetMode === '7day') {
      if (splitMode === '14day') {
        const w1 = splits.slice(0, 7).map(s => ({ ...s, id: s.id.replace('w1_', ''), dayOfWeek: s.dayOfWeek.replace('w1_', ''), name: s.name.replace('W1 ', '') }));
        setSplitMode('7day');
        updateSplits(w1);
      } else {
        const newSplits = WEEK_DEF.map(wd => ({
          id: `block_${wd.id}_${Math.random().toString(36).substring(2,7)}`,
          name: wd.full, isBlock: true, dayOfWeek: wd.id, days: []
        }))
        setSplitMode('7day');
        updateSplits(newSplits);
      }
    } else if (targetMode === '14day') {
      const w1 = (splitMode === '7day' ? splits : WEEK_DEF.map(wd => ({ id: `block_${wd.id}_new`, name: wd.full, isBlock: true, dayOfWeek: wd.id, days: [] })))
        .map(s => ({ ...s, id: `w1_${s.id}`, dayOfWeek: `w1_${s.dayOfWeek}`, name: `W1 ${s.name}` }));
      const w2Defs = W2_DEF || WEEK_DEF.map(d => ({ ...d, id: `w2_${d.id}`, full: `W2 ${d.full}` }));
      const w2 = w2Defs.map(wd => ({ id: `block_${wd.id}_${Math.random().toString(36).substring(2,7)}`, name: wd.full, isBlock: true, dayOfWeek: wd.id, days: [] }));
      setSplitMode('14day');
      updateSplits([...w1, ...w2]);
    } else if (targetMode === 'days') {
      const newSplits = DAY_DEFS.map(dd => ({
        id: `block_${dd.id}_${Math.random().toString(36).substring(2,7)}`,
        name: dd.full, isBlock: true, dayOfWeek: dd.id, days: []
      }))
      setSplitMode('days');
      updateSplits(newSplits);
    }
  }

  function executeDaySwap() {
    if (!swapFrom || !swapTo || swapFrom === swapTo) return;
    const newSplits = splits.map(s => {
      if (!s.isBlock) return s;
      if (s.dayOfWeek === swapFrom) {
        const other = splits.find(x => x.isBlock && x.dayOfWeek === swapTo);
        return { ...s, days: other?.days || [] };
      }
      if (s.dayOfWeek === swapTo) {
        const other = splits.find(x => x.isBlock && x.dayOfWeek === swapFrom);
        return { ...s, days: other?.days || [] };
      }
      return s;
    });
    updateSplits(newSplits);
    setShowSwapDays(false);
    setSwapFrom(null);
    setSwapTo(null);
  }

  function openExerciseSelection(template, dayId, mode) {
    const exercises = [];
    if (template.days) {
      template.days.forEach(d => {
        if (d.exercises) exercises.push(...d.exercises);
      });
    } else if (template.exercises) {
      exercises.push(...template.exercises);
    }
    
    const allIds = exercises.map(ex => ex.id);
    setImportSelection({
      template,
      dayId,
      mode,
      allExercises: exercises,
      selectedIds: allIds
    });
  }

  function toggleImportSelection(exId) {
    setImportSelection(prev => {
      if (!prev) return prev;
      const isSelected = prev.selectedIds.includes(exId);
      return {
        ...prev,
        selectedIds: isSelected 
          ? prev.selectedIds.filter(id => id !== exId)
          : [...prev.selectedIds, exId]
      };
    });
  }

  function confirmImportSelection() {
    if (!importSelection) return;
    const { template, dayId, mode, selectedIds } = importSelection;
    
    const newTmpl = JSON.parse(JSON.stringify(template));
    
    if (newTmpl.days) {
      newTmpl.days = newTmpl.days.map(d => ({
        ...d,
        exercises: (d.exercises || []).filter(ex => selectedIds.includes(ex.id))
      })).filter(d => d.exercises && d.exercises.length > 0);
    }
    if (newTmpl.exercises) {
      newTmpl.exercises = newTmpl.exercises.filter(ex => selectedIds.includes(ex.id));
    }
    
    handleImportToBlock(newTmpl, dayId, mode);
    setImportSelection(null);
  }

  const [showSaveSplitModal, setShowSaveSplitModal] = useState(false)
  const [saveSplitName, setSaveSplitName] = useState('')

  async function handleExportFullSplit() {
    setShowSaveSplitModal(true)
    setSaveSplitName('')
  }

  async function doExportFullSplit() {
    if (!saveSplitName.trim()) return;
    setShowSaveSplitModal(false)

    const newSplit = {
      id: `split_${Math.random().toString(36).substring(2, 9)}`,
      name: saveSplitName.trim(),
      cycleLength: splitMode === 'days' ? dayCount : cycleLength,
      splitMode,
      blocks: JSON.parse(JSON.stringify(splits))
    };

    try {
      const systemPlan = plans.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID);
      const currentLib = normalizeTrainingLibrary(systemPlan?.training);
      const nextLib = { ...currentLib, full_splits: [...(currentLib.full_splits || []), newSplit] };
      
      const { error } = await supabase
        .from('system')
        .upsert({ id: 'training_library', data: { training: nextLib } }, { onConflict: 'id' });
      
      if (error) throw error;
      
      setPlans(prev => {
        return prev.map(p => {
          if (p.id === SYSTEM_TEMPLATE_PLAN_ID) {
            return { ...p, training: nextLib };
          }
          return p;
        });
      });

      setSaveSplitName('')
    } catch (err) {
      console.error(err);
    }
  }

  async function updateSplitsDb(newSplits) {
    setPlans(prev => {
      const existing = prev.find(p => p.id === clientId)
      let nextTrainingPayload = newSplits

      if (clientId === SYSTEM_TEMPLATE_PLAN_ID && isTemplateView) {
        const currentLibrary = normalizeTrainingLibrary(existing?.training)
        nextTrainingPayload = { ...currentLibrary, [templateMode]: newSplits }
      }

      if (existing) {
        return prev.map(p => (p.id === clientId ? { ...p, training: nextTrainingPayload } : p))
      }
      return [...prev, { id: clientId, diet: [], training: nextTrainingPayload }]
    })

    try {
      if (clientId === SYSTEM_TEMPLATE_PLAN_ID) {
        const currentLibrary = normalizeTrainingLibrary(clientPlan.training)
        const nextTrainingPayload = isTemplateView
          ? { ...currentLibrary, [templateMode]: newSplits }
          : newSplits
        const { error } = await supabase
          .from('system')
          .upsert({ id: 'training_library', data: { training: nextTrainingPayload } }, { onConflict: 'id' })
        if (error) throw error
      } else {
        const currentSplitId = plans.find(p => p.id === clientId)?.active_split_id || null
        await saveTraining(clientId, newSplits, currentSplitId)
      }
    } catch (err) { console.error('Error updating splits:', err) }
  }

  function updateSplits(newSplits) {
    setLocalSplits(newSplits)
    updateSplitsDb(newSplits)
  }

  function updateBlockName(blockId, newName) {
    const newSplits = splits.map(s => s.id === blockId ? { ...s, name: newName } : s)
    updateSplits(newSplits)
  }

  function cloneExercise(exercise) {
    return { ...exercise, id: Math.random().toString(36).substring(2, 9) }
  }

  function cloneSession(session) {
    return {
      id: Math.random().toString(36).substring(2, 9),
      sessionType: session?.sessionType || 'main_session',
      exercises: (session?.exercises || []).map(cloneExercise),
    }
  }

  function normalizeTemplateSessions(template) {
    if (Array.isArray(template?.days) && template.days.length > 0) {
      return template.days.map(cloneSession)
    }
    if (Array.isArray(template?.exercises) && template.exercises.length > 0) {
      return [cloneSession({ sessionType: 'main_session', exercises: template.exercises })]
    }
    return []
  }

  function handleImportToBlock(template, dayId, mode = 'building_blocks') {
    const newSplits = splits.map(s => {
      if (s.dayOfWeek !== dayId || !s.isBlock) return s

      const currentDays = [...(s.days || [])]
      const importedSessions = normalizeTemplateSessions(template)

      if (mode === 'replace') {
        return { ...s, days: importedSessions }
      }

      const mergedDays = [...currentDays]
      const skippedTypes = []

      for (const imported of importedSessions) {
        const existingIdx = mergedDays.findIndex(daySession => daySession.sessionType === imported.sessionType)

        // Building blocks rule: same session type merges into the existing session.
        if (existingIdx >= 0) {
          mergedDays[existingIdx] = {
            ...mergedDays[existingIdx],
            exercises: [...(mergedDays[existingIdx].exercises || []), ...(imported.exercises || [])],
          }
          continue
        }

        if (mergedDays.length >= 5) {
          skippedTypes.push(imported.sessionType || 'unknown')
          continue
        }

        mergedDays.push(imported)
      }

      if (skippedTypes.length > 0) {
        const labels = skippedTypes.map(typeId => SESSION_TYPES.find(st => st.id === typeId)?.label || typeId)
        alert(`Some sessions were skipped because this day already has 5 session types: ${labels.join(', ')}`)
      }

      return { ...s, days: mergedDays }
    })

    updateSplits(newSplits)
    setShowImport(false)
  }

  async function importFullSplit(splitObj) {
    if (!window.confirm(`Are you sure you want to replace the current plan with the Full Split '${splitObj.name}'?`)) return;
    setCycleLength(splitObj.cycleLength || 7);
    updateSplits(splitObj.blocks);
    setShowImport(false);
    // Link this client to the master split for future cascading updates
    if (!isTemplateView && clientId) {
      try {
        await saveTraining(clientId, splitObj.blocks, splitObj.id);
        setPlans(prev => prev.map(p => p.id === clientId ? { ...p, active_split_id: splitObj.id } : p));
      } catch (err) { console.error('Failed to link split:', err); }
    }
  }

  function handleAddTemplate() {
    const newTemplate = {
      id: `template_${Math.random().toString(36).substring(2,9)}`,
      name: 'New Custom Template',
      isBlock: true,
      dayOfWeek: 'TMP',
      days: []
    }
    updateSplits([...splits, newTemplate])
  }

  function updateBlockName(blockId, newName) {
    const newSplits = splits.map(s => s.id === blockId ? { ...s, name: newName } : s)
    updateSplits(newSplits)
  }

  function deleteBlock(blockId) {
    if (!window.confirm('Delete this template?')) return;
    const newSplits = splits.filter(s => s.id !== blockId)
    updateSplits(newSplits)
  }

  function addSessionToBlock(blockId) {
    const newSplits = splits.map(s => {
      if (s.id === blockId) {
        // Enforce max 5 sessions (one of each type)
        if ((s.days || []).length >= 5) {
          alert("Maximum sessions reached for this day.")
          return s
        }
        // Find default unused type
        const usedTypes = (s.days || []).map(d => d.sessionType)
        const availableType = SESSION_TYPES.find(st => !usedTypes.includes(st.id))?.id || 'main_session'
        
        return {
          ...s,
          days: [...(s.days || []), {
             id: Math.random().toString(36).substring(2, 9),
             sessionType: availableType,
             exercises: []
          }]
        }
      }
      return s
    })
    updateSplits(newSplits)
  }

  function updateSessionType(blockId, sessionId, type) {
    const newSplits = splits.map(s => {
      if (s.id === blockId) {
        return { ...s, days: s.days.map(d => d.id === sessionId ? { ...d, sessionType: type } : d) }
      }
      return s
    })
    updateSplits(newSplits)
  }

  function deleteSession(blockId, sessionId) {
    const newSplits = splits.map(s => {
      if (s.id === blockId) {
        return { ...s, days: s.days.filter(d => d.id !== sessionId) }
      }
      return s
    })
    updateSplits(newSplits)
  }

  function saveEx(ex) {
    if (!showAddForSplit && !editEx) return
    const targetSessionId = showAddForSplit || editEx?.splitId

    const newSplits = splits.map(s => {
      if (s.isBlock && s.days) {
        return {
          ...s,
          days: s.days.map(d => {
            if (d.id === targetSessionId) {
               const list = d.exercises || []
               const idx = list.findIndex(x => x.id === ex.id)
               const upd = idx >= 0 ? list.map(x => (x.id === ex.id ? ex : x)) : [...list, ex]
               return { ...d, exercises: upd }
            }
            return d
          })
        }
      }
      return s
    })
    updateSplits(newSplits)
    setEditEx(null)
    setShowAddForSplit(null)
  }

  function delEx(sessionId, exId) {
    const newSplits = splits.map(s => {
      if (s.isBlock && s.days) {
        return {
          ...s,
          days: s.days.map(d => d.id === sessionId ? { ...d, exercises: d.exercises.filter(e => e.id !== exId) } : d)
        }
      }
      return s
    })
    updateSplits(newSplits)
  }

  const totalExercises = splits.reduce((acc, s) => acc + (s.days || []).reduce((dAcc, d) => dAcc + (d.exercises?.length || 0), 0), 0)

  const systemPlan = plans.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID)
  const normalizedTrainingLibrary = normalizeTrainingLibrary(systemPlan?.training)
  const trainingTemplates = trainingImportMode === 'full_splits'
    ? (normalizedTrainingLibrary.full_splits || [])
    : (trainingImportMode === 'replace'
      ? normalizedTrainingLibrary.whole_day
      : normalizedTrainingLibrary.building_blocks)

  const filteredTemplates = useMemo(() => {
    if (!importSearch) return trainingTemplates;
    const lower = importSearch.toLowerCase();
    return trainingTemplates.filter(tmpl => tmpl.name.toLowerCase().includes(lower));
  }, [trainingTemplates, importSearch]);

  const [blockToSaveAsTemplate, setBlockToSaveAsTemplate] = useState(null)
  const [blockTemplateForm, setBlockTemplateForm] = useState({ name: '', description: '', intensity: null })
  const [isSavingBlockTemplate, setIsSavingBlockTemplate] = useState(false)

  async function handleSaveBlockAsTemplate() {
    if (!blockTemplateForm.name) return alert('Name is required')
    setIsSavingBlockTemplate(true)
    try {
      const templateToSave = {
        ...blockToSaveAsTemplate,
        id: `template_${Math.random().toString(36).substring(2,9)}`,
        name: blockTemplateForm.name,
        description: blockTemplateForm.description,
        intensity: blockTemplateForm.intensity,
        isBlock: true,
        dayOfWeek: 'TMP',
        days: (blockToSaveAsTemplate.days || []).map(cloneSession)
      }
      
      const { data: sysData, error: sysErr } = await supabase.from('system').select('data').eq('id', 'training_library').maybeSingle()
      if (sysErr) throw sysErr
      
      const currentLibrary = sysData?.data?.training || { whole_day: [], building_blocks: [] }
      const newWholeDay = [...(currentLibrary.whole_day || []), templateToSave]
      const nextLibrary = { ...currentLibrary, whole_day: newWholeDay }
      
      const { error: updErr } = await supabase.from('system').upsert({
        id: 'training_library',
        data: { training: nextLibrary }
      }, { onConflict: 'id' })
      if (updErr) throw updErr
      
      setBlockToSaveAsTemplate(null)
      setBlockTemplateForm({ name: '', description: '', intensity: null })
      
      setPlans(prev => prev.map(p => {
        if (p.id === SYSTEM_TEMPLATE_PLAN_ID) {
          const l = normalizeTrainingLibrary(p.training)
          return { ...p, training: { ...l, whole_day: newWholeDay } }
        }
        return p
      }))
      
    } catch (e) {
      console.error(e)
      alert('Failed to save template')
    }
    setIsSavingBlockTemplate(false)
  }

  const [reorderBlockId, setReorderBlockId] = useState(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnd = (event, blockId) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const newSplits = splits.map(s => {
        if (s.id === blockId && s.days) {
          const oldIndex = s.days.findIndex(d => d.id === active.id)
          const newIndex = s.days.findIndex(d => d.id === over.id)
          return { ...s, days: arrayMove(s.days, oldIndex, newIndex) }
        }
        return s
      })
      updateSplits(newSplits)
    }
  }

  return (
    <div>
      {!isTemplateView && (
        <div className="flex gap-2 mb-6 border-b border-white/4 pb-4">
          <button
            onClick={() => setViewMode('plan')}
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${viewMode === 'plan' ? 'bg-amber-500 text-slate-900 shadow-md' : 'bg-white/3 text-zinc-400 hover:bg-white/5 border border-transparent'}`}
          >
            {t("📋 Plan Builder")}
          </button>
          <button
            onClick={() => setViewMode('progress')}
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${viewMode === 'progress' ? 'bg-amber-500 text-slate-900 shadow-md' : 'bg-white/3 text-zinc-400 hover:bg-white/5 border border-transparent'}`}
          >
            {t("📈 Client Progress")}
          </button>
        </div>
      )}

      {viewMode === 'progress' && !isTemplateView ? (
        <TrainingProgressView clientId={clientId} clientPlan={clientPlan} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6 animate-fade-in">
            <div>
              <p className="text-xs text-zinc-500 uppercase tracking-widest font-bold mb-0.5">
                {isTemplateView ? 'Training Template Builder' : (splitMode === 'days' ? 'Day-Based Split Architect' : cycleLength === 14 ? '14-Day Cycle Architect' : '7-Day Block Architect')}
              </p>
              <h3 className="text-2xl font-black text-white">{clientName}</h3>
              <p className="text-sm text-zinc-400 mt-0.5">
                {splitMode === 'days' ? `${dayCount} Training Days` : cycleLength === 14 ? '2-Week Alternating Cycle' : 'Fixed 7-Day Cycle'} · {totalExercises} exercises total
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="bg-zinc-900 border border-amber-500/30 rounded-xl p-1.5 flex flex-wrap items-center shadow-[0_0_15px_rgba(245,158,11,0.15)]">
                <button 
                  onClick={() => {
                    if (splitMode === '7day') return;
                    setPendingSplitSwitch('7day');
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-black transition-all ${splitMode === '7day' ? 'bg-amber-500 text-slate-900 shadow-sm' : 'text-zinc-400 hover:text-white'}`}
                >
                  7-Day
                </button>
                <button 
                  onClick={() => {
                    if (splitMode === '14day') return;
                    setPendingSplitSwitch('14day');
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-black transition-all ${splitMode === '14day' ? 'bg-amber-500 text-slate-900 shadow-sm' : 'text-zinc-400 hover:text-white'}`}
                >
                  14-Day
                </button>
                <button 
                  onClick={() => {
                    if (splitMode === 'days') return;
                    setPendingSplitSwitch('days');
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-black transition-all flex items-center gap-2 ${splitMode === 'days' ? 'bg-amber-500 text-slate-900 shadow-sm' : 'text-emerald-500/80 hover:text-emerald-400'}`}
                >
                  Day-Based <span className="text-[10px] uppercase tracking-widest bg-emerald-500/20 px-1.5 py-0.5 rounded border border-emerald-500/30">New</span>
                </button>
              </div>
              {/* Inline split switch confirmation */}
              {pendingSplitSwitch && (
                <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2 animate-fade-in">
                  <span className="text-xs font-bold text-amber-400">
                    {t('Switch to')} {pendingSplitSwitch === '7day' ? '7-Day' : pendingSplitSwitch === '14day' ? '14-Day' : `Day-Based (${dayCount} days)`}?
                  </span>
                  <button
                    onClick={() => executeSplitSwitch(pendingSplitSwitch)}
                    className="px-3 py-1 rounded-lg bg-amber-500 text-slate-900 text-xs font-black hover:bg-amber-400 transition"
                  >
                    {t('Confirm')}
                  </button>
                  <button
                    onClick={() => setPendingSplitSwitch(null)}
                    className="px-3 py-1 rounded-lg bg-white/5 text-zinc-400 text-xs font-black hover:bg-white/10 transition"
                  >
                    {t('Cancel')}
                  </button>
                </div>
              )}
              {/* Day count stepper for day-based mode */}
              {splitMode === 'days' && (
                <div className="flex items-center gap-2 bg-zinc-900 border border-emerald-500/30 rounded-xl px-3 py-1.5">
                  <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">{t('Days')}</span>
                  <button
                    onClick={() => {
                      if (dayCount <= 2) return;
                      const newCount = dayCount - 1;
                      setDayCount(newCount);
                      const newDefs = Array.from({ length: newCount }, (_, i) => ({ id: `day${i + 1}`, full: `Day ${i + 1}` }))
                      const newSplits = newDefs.map(dd => {
                        const existing = splits.find(s => s.dayOfWeek === dd.id)
                        return existing || { id: `block_${dd.id}_${Math.random().toString(36).substring(2,7)}`, name: dd.full, isBlock: true, dayOfWeek: dd.id, days: [] }
                      })
                      updateSplits(newSplits);
                    }}
                    className="w-7 h-7 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white font-black text-sm hover:bg-white/10 transition"
                  >−</button>
                  <span className="text-lg font-black text-emerald-400 w-6 text-center">{dayCount}</span>
                  <button
                    onClick={() => {
                      if (dayCount >= 14) return;
                      const newCount = dayCount + 1;
                      setDayCount(newCount);
                      const newDefs = Array.from({ length: newCount }, (_, i) => ({ id: `day${i + 1}`, full: `Day ${i + 1}` }))
                      const newSplits = newDefs.map(dd => {
                        const existing = splits.find(s => s.dayOfWeek === dd.id)
                        return existing || { id: `block_${dd.id}_${Math.random().toString(36).substring(2,7)}`, name: dd.full, isBlock: true, dayOfWeek: dd.id, days: [] }
                      })
                      updateSplits(newSplits);
                    }}
                    className="w-7 h-7 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white font-black text-sm hover:bg-white/10 transition"
                  >+</button>
                </div>
              )}
              {!isTemplateView && (
                <div className="flex items-center gap-2 flex-wrap">
                  <Btn onClick={() => setShowSwapDays(true)} variant="outline" className="border-zinc-500/50 text-zinc-400 hover:bg-zinc-500/10 hover:text-white">
                    {t("🔄 Swap Days")}
                  </Btn>
                  <Btn onClick={() => setShowImport(true)} variant="outline" className="border-amber-500/50 text-amber-500 hover:bg-amber-500/10">
                    {t("📥 Import")}
                  </Btn>
                  <Btn onClick={handleExportFullSplit} variant="solid" className="bg-amber-500 text-slate-900 border-none hover:bg-amber-400">
                    {t("📤 Save Split")}
                  </Btn>
                </div>
              )}
            </div>
          </div>

      <div className="space-y-6">
        {splits.map((node, nodeIndex) => {
          if (!node.isBlock) return null // Strict protection against legacy flat arrays
          
          return (
            <div key={node.id} className="border-2 border-slate-900 rounded-2xl overflow-hidden animate-slide-up shadow-md" style={{ animationFillMode: 'both', animationDelay: `${nodeIndex * 0.05}s` }}>
              <div className="bg-slate-900 px-5 py-4 flex flex-wrap items-center justify-between gap-2 group">
                <div className="flex items-center gap-3 w-full">
                  <span className="text-amber-400 font-black tracking-widest text-xs uppercase border border-amber-400/30 px-2 py-1 rounded bg-amber-400/10 whitespace-nowrap">
              {isTemplateView ? 'TMPLT' : node.dayOfWeek.startsWith('day') ? node.dayOfWeek.toUpperCase().replace('DAY', 'DAY ') : node.dayOfWeek.replace('w1_', 'W1 ').replace('w2_', 'W2 ').toUpperCase()}
                  </span>
                  {isTemplateView || (splitMode === 'days') ? (
                     <input 
                        type="text" 
                        value={node.name} 
                        onChange={(e) => updateBlockName(node.id, e.target.value)} 
                        placeholder={node.dayOfWeek?.startsWith('day') ? `Day ${node.dayOfWeek.replace('day', '')} name (e.g. Push, Pull, Legs)` : ''}
                        className="bg-transparent border-b border-white/0 focus:border-amber-400 outline-none text-white px-1 font-black text-lg w-full max-w-sm transition-colors hover:border-white/20"
                     />
                  ) : (
                     <h4 className="text-lg font-black text-white">{node.name.replace('W1 ', '').replace('W2 ', '')}</h4>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 ml-4">
                  {(node.days || []).length > 0 && (
                     <Btn variant="outline" size="sm" onClick={() => { setBlockToSaveAsTemplate(node); setBlockTemplateForm({ name: '', description: '', intensity: null }) }} className="whitespace-nowrap transition-opacity">
                       💾 Save Day as Template
                     </Btn>
                  )}
                  {(node.days || []).length > 1 && (
                    <button
                      onClick={() => setReorderBlockId(reorderBlockId === node.id ? null : node.id)}
                      className={`whitespace-nowrap px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                        reorderBlockId === node.id 
                          ? 'bg-amber-500 text-slate-900 shadow-md ring-2 ring-amber-500/50' 
                          : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10 border border-white/5'
                      }`}
                    >
                      {reorderBlockId === node.id ? 'Done Reordering' : 'Reorder Sections'}
                    </button>
                  )}
                  {isTemplateView && (
                     <Btn variant="danger" size="sm" onClick={() => deleteBlock(node.id)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">🗑️</Btn>
                  )}
                </div>
              </div>

              <div className="bg-white/5 p-4">
                 <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => handleDragEnd(e, node.id)}>
                   <SortableContext items={(node.days || []).map(d => d.id)} strategy={verticalListSortingStrategy}>
                     {(node.days || []).map(session => (
                        <SortableSession 
                          key={session.id}
                          id={session.id}
                          session={session} 
                          parentBlock={node}
                          isReorderingMode={reorderBlockId === node.id}
                          updateSessionType={updateSessionType}
                          deleteSession={deleteSession}
                          setChartEx={setChartEx}
                          setShowAddForSplit={setShowAddForSplit}
                          setEditEx={setEditEx}
                          delEx={delEx}
                          handleExDragEnd={(event) => {
                            const { active, over } = event;
                            if (over && active.id !== over.id) {
                              const newSplits = splits.map(s => {
                                if (s.id === node.id && s.days) {
                                  return {
                                    ...s,
                                    days: s.days.map(d => {
                                      if (d.id === session.id && d.exercises) {
                                        const oldIndex = d.exercises.findIndex(e => e.id === active.id)
                                        const newIndex = d.exercises.findIndex(e => e.id === over.id)
                                        return { ...d, exercises: arrayMove(d.exercises, oldIndex, newIndex) }
                                      }
                                      return d
                                    })
                                  }
                                }
                                return s
                              })
                              updateSplits(newSplits)
                            }
                          }}
                          t={t}
                        />
                     ))}
                   </SortableContext>
                 </DndContext>
                 
                 {(node.days || []).length < 5 && (
                   <button
                     onClick={() => addSessionToBlock(node.id)}
                     className="w-full mt-4 py-3 border-2 border-dashed border-stone-300/30 rounded-xl text-zinc-400 font-bold hover:border-slate-400 hover:text-slate-200 hover:bg-zinc-900 transition shadow-sm bg-white/3"
                   >
                     ＋ Add Session to {node.name}
                   </button>
                 )}
              </div>
            </div>
          )
        })}

        {isTemplateView && (
           <button
             onClick={handleAddTemplate}
             className="w-full mt-6 py-4 border-2 border-dashed border-amber-500/30 rounded-2xl text-amber-500 font-black tracking-widest hover:border-amber-400 hover:text-amber-400 hover:bg-amber-500/10 transition shadow-sm uppercase"
           >
             {t("＋ Create New Template")}
           </button>
        )}
      </div>

      {blockToSaveAsTemplate && (
        <Modal 
          open={true} 
          onClose={() => setBlockToSaveAsTemplate(null)}
          title="Save Day as Template"
        >
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              Save this <strong className="text-white">{blockToSaveAsTemplate.name}</strong> day to your Templates Library to quickly insert it for other clients.
            </p>
            <Field 
              label="Template Name" 
              value={blockTemplateForm.name}
              onChange={(v) => setBlockTemplateForm(p => ({ ...p, name: v }))}
              placeholder="e.g., Push Day Intensity v1"
            />
            <Field 
              label="Description (Optional)" 
              value={blockTemplateForm.description}
              onChange={(v) => setBlockTemplateForm(p => ({ ...p, description: v }))}
              placeholder="e.g., Good for intermediate lifters..."
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-zinc-500 uppercase" style={{ fontFamily: "'Outfit',sans-serif", letterSpacing: '0.08em' }}>
                Intensity Level
              </label>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map(level => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setBlockTemplateForm(p => ({ ...p, intensity: level }))}
                    className={`flex-1 py-1.5 text-sm font-bold border rounded-lg transition-all ${
                      blockTemplateForm.intensity === level 
                        ? 'bg-amber-500 text-black border-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.3)]' 
                        : 'bg-black/40 text-zinc-500 border-white/10 hover:border-amber-500/50 hover:text-amber-500'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6 pt-5 border-t border-white/4">
              <Btn variant="outline" onClick={() => setBlockToSaveAsTemplate(null)}>{t("Cancel")}</Btn>
              <Btn onClick={handleSaveBlockAsTemplate} disabled={isSavingBlockTemplate}>
                {isSavingBlockTemplate ? 'Saving...' : '💾 Save Template'}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      <ExerciseForm
        open={!!showAddForSplit || !!editEx}
        onClose={() => {
          setShowAddForSplit(null)
          setEditEx(null)
        }}
        initial={editEx}
        onSave={saveEx}
        buildingBlocks={normalizedTrainingLibrary.building_blocks || []}
      />

      <ProgressionChartModal 
        open={!!chartEx}
        onClose={() => setChartEx(null)}
        exerciseId={chartEx?.id}
        clientId={clientId}
        exerciseName={chartEx?.name}
        history={chartEx ? (clientPlan.exerciseHistory?.[chartEx.id] || null) : null}
      />

      {/* Swap Days Modal */}
      {showSwapDays && (
        <Modal open={showSwapDays} onClose={() => { setShowSwapDays(false); setSwapFrom(null); setSwapTo(null); }} title="🔄 Swap Training Days">
          <div className="space-y-6">
            <p className="text-sm text-zinc-400">
              Select two days to swap their training content. All sessions and exercises will move to the other day. Rest days (empty) can be used to clear a day.
            </p>

            {/* Two column picker */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-4 items-start">
              {/* From */}
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-3">From</p>
                <div className="space-y-2">
                  {splits.filter(s => s.isBlock).map(s => {
                    const sessionCount = (s.days || []).length;
                    const exCount = (s.days || []).reduce((a, d) => a + (d.exercises?.length || 0), 0);
                    const isSelected = swapFrom === s.dayOfWeek;
                    const isDisabled = swapTo === s.dayOfWeek;
                    return (
                      <button
                        key={s.id}
                        disabled={isDisabled}
                        onClick={() => setSwapFrom(isSelected ? null : s.dayOfWeek)}
                        className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.1)]'
                            : isDisabled
                            ? 'border-white/4 text-zinc-700 cursor-not-allowed'
                            : 'border-white/8 text-zinc-300 hover:border-white/20 hover:bg-white/3'
                        }`}
                      >
                        <div className="font-black text-sm">{s.name.replace('W1 ', '').replace('W2 ', '')}</div>
                        <div className="text-[10px] mt-0.5 opacity-60">
                          {sessionCount === 0 ? 'Rest Day' : `${sessionCount} session${sessionCount !== 1 ? 's' : ''} · ${exCount} exercises`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Swap Arrow */}
              <div className="hidden sm:flex flex-col items-center justify-center pt-8 gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center border transition-all ${
                  swapFrom && swapTo ? 'bg-amber-500/15 border-amber-500/40 text-amber-400' : 'border-white/10 text-zinc-600'
                }`}>
                  <svg className="w-5 h-5 rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
                  </svg>
                </div>
              </div>

              {/* To */}
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-3">To</p>
                <div className="space-y-2">
                  {splits.filter(s => s.isBlock).map(s => {
                    const sessionCount = (s.days || []).length;
                    const exCount = (s.days || []).reduce((a, d) => a + (d.exercises?.length || 0), 0);
                    const isSelected = swapTo === s.dayOfWeek;
                    const isDisabled = swapFrom === s.dayOfWeek;
                    return (
                      <button
                        key={s.id}
                        disabled={isDisabled}
                        onClick={() => setSwapTo(isSelected ? null : s.dayOfWeek)}
                        className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-amber-500/10 border-amber-500/40 text-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.1)]'
                            : isDisabled
                            ? 'border-white/4 text-zinc-700 cursor-not-allowed'
                            : 'border-white/8 text-zinc-300 hover:border-white/20 hover:bg-white/3'
                          }`}
                      >
                        <div className="font-black text-sm">{s.name.replace('W1 ', '').replace('W2 ', '')}</div>
                        <div className="text-[10px] mt-0.5 opacity-60">
                          {sessionCount === 0 ? 'Rest Day' : `${sessionCount} session${sessionCount !== 1 ? 's' : ''} · ${exCount} exercises`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Preview strip */}
            {swapFrom && swapTo && (() => {
              const fromBlock = splits.find(s => s.isBlock && s.dayOfWeek === swapFrom);
              const toBlock   = splits.find(s => s.isBlock && s.dayOfWeek === swapTo);
              return (
                <div className="flex items-center justify-center gap-3 py-3 px-4 bg-amber-500/5 border border-amber-500/20 rounded-xl text-sm">
                  <span className="font-black text-white">{fromBlock?.name.replace('W1 ', '').replace('W2 ', '')}</span>
                  <span className="text-amber-500 font-black">⟷</span>
                  <span className="font-black text-white">{toBlock?.name.replace('W1 ', '').replace('W2 ', '')}</span>
                  <span className="text-zinc-500 text-xs ml-1">contents will swap</span>
                </div>
              );
            })()}

            <div className="flex gap-3 pt-2 border-t border-white/6">
              <Btn variant="outline" onClick={() => { setShowSwapDays(false); setSwapFrom(null); setSwapTo(null); }}>{t('Cancel')}</Btn>
              <Btn
                onClick={executeDaySwap}
                disabled={!swapFrom || !swapTo || swapFrom === swapTo}
                className="flex-1 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                🔄 {t('Swap Days')}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* Import Modal */}
      {showImport && (
        <Modal open={showImport} onClose={() => { setShowImport(false); setImportSearch(''); setImportSelection(null); }} title={importSelection ? `Customize Import: ${importSelection.template.name}` : "Import Training Template"}>
          {importSelection ? (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm text-zinc-400">
                  Select exercises to import into <span className="text-amber-400 font-bold uppercase">{importSelection.dayId}</span>.
                </p>
                <button 
                  onClick={() => setImportSelection(prev => ({ ...prev, selectedIds: prev.selectedIds.length === prev.allExercises.length ? [] : prev.allExercises.map(ex => ex.id) }))}
                  className="text-xs text-amber-500 hover:text-amber-400 font-bold border border-amber-500/30 px-2 py-1 rounded"
                >
                  {importSelection.selectedIds.length === importSelection.allExercises.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="space-y-2 max-h-[50vh] overflow-y-auto custom-scrollbar pr-2">
                {importSelection.allExercises.length === 0 ? (
                   <p className="text-center text-sm py-4 italic opacity-50">No exercises found in this template.</p>
                ) : importSelection.allExercises.map((ex, i) => {
                   const isSel = importSelection.selectedIds.includes(ex.id);
                   return (
                     <div 
                       key={i} 
                       onClick={() => toggleImportSelection(ex.id)} 
                       className={`p-3 rounded-xl cursor-pointer transition-all flex items-center gap-4 border ${isSel ? 'bg-amber-500/10 border-amber-500/50' : 'bg-black/40 border-white/5 opacity-60 hover:opacity-100 hover:border-white/20'}`}
                     >
                        <div className={`w-5 h-5 flex-shrink-0 rounded flex items-center justify-center border transition-colors ${isSel ? 'bg-amber-500 border-amber-500 text-black' : 'border-white/20 text-transparent'}`}>
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                        </div>
                        <div>
                          <div className={`font-bold text-sm transition-colors ${isSel ? 'text-amber-400' : 'text-white'}`}>{ex.name}</div>
                          <div className="text-xs text-zinc-400 mt-0.5">{ex.sets} sets x {ex.reps} reps</div>
                        </div>
                     </div>
                   );
                })}
              </div>

              <div className="flex gap-3 pt-4 border-t border-white/10 mt-4">
                <Btn variant="outline" onClick={() => setImportSelection(null)} className="w-1/3 text-zinc-400 border-white/10 hover:bg-white/5">← Back</Btn>
                <Btn onClick={confirmImportSelection} className="flex-1 bg-amber-500 hover:bg-amber-400 text-black border-none">
                  Import {importSelection.selectedIds.length} Exercises
                </Btn>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-2 mb-4 border-b border-white/6 pb-3">
                <button
                  onClick={() => setTrainingImportMode('replace')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${trainingImportMode === 'replace' ? 'bg-amber-500 text-black shadow-sm' : 'bg-white/5 text-zinc-300 hover:bg-white/10'}`}
                >
                  {t("Full Day Replacement")}
                </button>
                <button
                  onClick={() => setTrainingImportMode('building_blocks')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${trainingImportMode === 'building_blocks' ? 'bg-amber-500 text-black shadow-sm' : 'bg-white/5 text-zinc-300 hover:bg-white/10'}`}
                >
                  {t("Building Blocks")}
                </button>
                <button
                  onClick={() => setTrainingImportMode('full_splits')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${trainingImportMode === 'full_splits' ? 'bg-amber-500 text-black shadow-sm' : 'bg-white/5 text-zinc-300 hover:bg-white/10'}`}
                >
                  {t("Full Splits")}
                </button>
              </div>
              <p className="text-sm text-zinc-400 mb-4">
                {trainingImportMode === 'replace'
                  ? 'Select a template, then choose a day to fully replace its sessions.'
                  : trainingImportMode === 'building_blocks'
                  ? 'Select a template, then choose a day to add sessions or merge same-type sessions.'
                  : 'Select a Full Split template to completely replace the entire plan architecture.'}
              </p>

              {trainingTemplates.length === 0 ? (
                <div className="text-center py-6 text-zinc-500 text-sm">
                  No Training Templates found.
                </div>
              ) : (
                <>
                  {trainingTemplates.length > 5 && (
                     <div className="relative mb-4">
                       <input
                         type="text"
                         placeholder="Search templates..."
                         value={importSearch}
                         onChange={(e) => setImportSearch(e.target.value)}
                         className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400 transition"
                       />
                       {importSearch && (
                         <button onClick={() => setImportSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white transition">✕</button>
                       )}
                     </div>
                  )}

                  {filteredTemplates.length === 0 && importSearch ? (
                     <div className="text-center py-6 text-zinc-500 text-sm italic">
                       No templates match your search.
                     </div>
                  ) : filteredTemplates.map(tmpl => (
                     <div key={tmpl.id} className="p-4 border border-white/6 rounded-xl bg-white/3">
                       <div className="flex justify-between items-center mb-4">
                         <h4 className="font-bold text-white flex items-center gap-2">
                           {tmpl.name} 
                           <span className="text-[10px] text-zinc-500 font-normal">
                             ({trainingImportMode === 'full_splits' ? `${tmpl.cycleLength || 7}-Day Cycle` : `${tmpl.exercises?.length || tmpl.days?.flatMap(d=>d.exercises||[]).length || 0} exercises`})
                           </span>
                           {tmpl.intensity && (
                             <span className="text-[10px] flex items-center justify-center bg-amber-500/10 text-amber-500 border border-amber-500/20 px-1.5 py-0.5 rounded font-black tracking-widest">
                               🔥 LVL {tmpl.intensity}
                             </span>
                           )}
                         </h4>
                         {trainingImportMode === 'full_splits' && (
                           <button onClick={(e) => { e.stopPropagation(); importFullSplit(tmpl); }} className="px-3 py-1.5 bg-amber-500 text-black rounded-lg text-xs font-bold hover:bg-amber-400">
                             Import Entire Split
                           </button>
                         )}
                       </div>
                       {trainingImportMode !== 'full_splits' && (
                         <div className="flex flex-wrap gap-2 items-center">
                           <span className="text-xs text-zinc-400 py-1.5 border-r border-white/10 pr-2 pb-0 mb-0">{t("Import to:")}</span>
                           {ACTIVE_DEFS.map(wd => (
                             <button 
                               key={wd.id}
                               onClick={(e) => { e.stopPropagation(); openExerciseSelection(tmpl, wd.id, trainingImportMode); }}
                               className="text-xs font-bold px-2 py-1 rounded bg-white/5 hover:bg-amber-500 hover:text-black transition"
                             >
                               {wd.id.replace('w1_', 'W1 ').replace('w2_', 'W2 ').toUpperCase()}
                             </button>
                           ))}
                         </div>
                       )}
                     </div>
                  ))}
                </>
              )}
            </div>
          )}
        </Modal>
      )}
        </>
      )}

      {/* Save Split Name Modal */}
      {showSaveSplitModal && (
        <Modal open={showSaveSplitModal} onClose={() => setShowSaveSplitModal(false)} title="📤 Save Full Split Template">
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              {t("Give this split a name so you can import it for other clients.")}
            </p>
            <Field
              label={t("Split Name")}
              value={saveSplitName}
              onChange={setSaveSplitName}
              placeholder={t("e.g. Push/Pull/Legs 4-Day")}
              autoFocus
            />
            <div className="flex gap-2 justify-end pt-2 border-t border-white/5">
              <Btn variant="outline" onClick={() => setShowSaveSplitModal(false)}>{t("Cancel")}</Btn>
              <Btn
                onClick={doExportFullSplit}
                disabled={!saveSplitName.trim()}
                className="disabled:opacity-40"
              >
                💾 {t("Save Template")}
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// CLIENT — Diet View
// ═══════════════════════════════════════════════════════════════
export function DietView({ plan }) {
  const { t } = useTranslation();
  // ═══════ Phase 3: Weekly-aware diet view ═══════
  const DAY_KEYS = ['everyday', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const DAY_LABELS = { everyday: 'All', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
  const TODAY_MAP = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const todayKey = TODAY_MAP[new Date().getDay()]

  function parseWeeklyDiet(raw) {
    if (!raw) return { everyday: [] }
    if (Array.isArray(raw)) return { everyday: raw }
    return { everyday: [], ...raw }
  }
  const weeklyDiet = parseWeeklyDiet(plan?.diet)

  // Default to today's specific day if it has meals, else fall back to 'everyday'
  const defaultDay = (weeklyDiet[todayKey]?.length > 0) ? todayKey : 'everyday'
  const [activeDay, setActiveDay] = useState(defaultDay)

  // Combine: show today's specific meals + "everyday" meals
  const dayMeals = weeklyDiet[activeDay] || []
  const everydayMeals = activeDay !== 'everyday' ? (weeklyDiet['everyday'] || []) : []
  const meals = [...everydayMeals, ...dayMeals]

  // Check if we have any weekly data at all (to decide whether to show day tabs)
  const hasWeeklyData = DAY_KEYS.some(d => d !== 'everyday' && (weeklyDiet[d]?.length > 0))

  const [checked, setChecked] = useState({})
  const [mealStatus, setMealStatus] = useState({}) // { mealId: 'completed' | 'skipped' }
  const [swapModalOpen, setSwapModalOpen] = useState(false)
  const [itemToSwap, setItemToSwap] = useState(null) // { mealId, itemIndex, itemData }
  const [swappedItemsProps, setSwappedItemsProps] = useState({}) // track client-side swaps without reloading full plan

  // ─── Persist check-offs so they survive navigation / refresh ───
  // One row per client per day doubles as the meal-adherence history.
  const clientId = plan?.id
  const logDate = (() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })()
  const [logReady, setLogReady] = useState(false)
  const saveTimer = useRef(null)

  useEffect(() => {
    if (!clientId) { setLogReady(true); return }
    let mounted = true
    ;(async () => {
      try {
        const { data } = await supabase
          .from('meal_checkins')
          .select('data')
          .eq('client_id', clientId)
          .eq('log_date', logDate)
          .maybeSingle()
        if (mounted && data?.data) {
          if (data.data.checked) setChecked(data.data.checked)
          if (data.data.mealStatus) setMealStatus(data.data.mealStatus)
        }
      } catch (err) {
        console.error('Failed to load meal check-ins:', err)
      } finally {
        if (mounted) setLogReady(true)
      }
    })()
    return () => { mounted = false }
  }, [clientId, logDate])

  useEffect(() => {
    if (!clientId || !logReady) return
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      try {
        await supabase.from('meal_checkins').upsert({
          client_id: clientId,
          log_date: logDate,
          data: { checked, mealStatus },
          updated_at: new Date().toISOString(),
        }, { onConflict: 'client_id,log_date' })
      } catch (err) {
        console.error('Failed to save meal check-ins:', err)
      }
    }, 600)
    return () => clearTimeout(saveTimer.current)
  }, [checked, mealStatus, clientId, logDate, logReady])

  const toggle = (mealId, itemId) => {
    const k = `${mealId}|${itemId}`
    setChecked(c => ({ ...c, [k]: !c[k] }))
  }
  const isMealDone = m => m.items.every(it => checked[`${m.id}|${it.id}`]) || mealStatus[m.id] === 'completed'
  const isMealSkipped = m => mealStatus[m.id] === 'skipped'
  const totalItems = meals.reduce((a, m) => a + m.items.length, 0)
  const doneItems = meals.reduce(
    (a, m) => a + (mealStatus[m.id] === 'completed' ? m.items.length : m.items.filter(it => checked[`${m.id}|${it.id}`]).length),
    0,
  )
  const pct = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0

  // Calculate daily totals from calculated meal/item data if present
  const dailyTotals = meals.reduce((acc, meal) => {
    // Priority 1: If meal has calculated items with macros, sum them (item-level precision)
    if (meal.items && meal.items.some(it => it.calories)) {
      meal.items.forEach(it => {
        acc.calories += parseFloat(it.calories || 0)
        acc.protein += parseFloat(it.protein || 0)
        acc.carbs += parseFloat(it.carbs || 0)
        acc.fat += parseFloat(it.fat || 0)
      })
    } else if (meal.protein || meal.carbs || meal.fat) {
      // Priority 2: Meal-level macro fields (custom meals with separate P/C/F)
      acc.calories += parseFloat(meal.calories || 0)
      acc.protein += parseFloat(meal.protein || 0)
      acc.carbs += parseFloat(meal.carbs || 0)
      acc.fat += parseFloat(meal.fat || 0)
    } else if (meal.calories) {
      // Priority 3: Just calories (legacy)
      acc.calories += parseFloat(meal.calories || 0)
    }
    return acc
  }, { calories: 0, protein: 0, carbs: 0, fat: 0 })

  const hasCalculatedMacros = dailyTotals.protein > 0 || dailyTotals.carbs > 0 || dailyTotals.fat > 0

  return (
    <div className="space-y-4">
      {/* Day Tabs for Clients (only if weekly data exists) */}
      {hasWeeklyData && (
        <div className="flex flex-wrap gap-1 p-1 bg-black/20 rounded-xl border border-white/5">
          {DAY_KEYS.map(d => {
            const count = (weeklyDiet[d] || []).length
            const isActive = activeDay === d
            const isToday = d === todayKey
            return (
              <button
                key={d}
                onClick={() => setActiveDay(d)}
                className={`relative px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${isActive
                  ? 'text-slate-900 shadow-md'
                  : isToday ? 'text-amber-400 bg-amber-500/10' : 'text-zinc-500 hover:text-white hover:bg-white/5'}`}
                style={isActive ? { background: S.amber } : {}}
              >
                {DAY_LABELS[d]}
                {isToday && !isActive && <span className="ml-0.5 text-[8px]">•</span>}
              </button>
            )
          })}
        </div>
      )}
      {/* ═══════ Premium Macro Ring Dashboard ═══════ */}
      <div className="rounded-2xl border border-white/6 p-5 sm:p-6 relative overflow-hidden" style={{ background: 'rgba(24, 24, 27, 0.4)', backdropFilter: 'blur(12px)' }}>
        {/* Subtle ambient glow */}
        <div className="absolute -top-20 -right-20 w-40 h-40 rounded-full opacity-20 blur-3xl" style={{ background: `radial-gradient(circle, ${S.amber}, transparent)` }} />

        <div className="flex flex-col sm:flex-row items-center gap-6 relative z-10">
          {/* SVG Donut Ring */}
          {(() => {
            const size = 180 // Increased to prevent clipping of outer progress ring
            const stroke = 14
            const radius = (160 - stroke) / 2 // Inner radius remains the same
            const circumference = 2 * Math.PI * radius
            
            // Macro data
            const p = Math.round(dailyTotals.protein)
            const c = Math.round(dailyTotals.carbs)
            const f = Math.round(dailyTotals.fat)
            const cal = Math.round(dailyTotals.calories)
            const totalG = p + c + f || 1
            
            // Segment percentages (of the ring)
            const pPct = p / totalG
            const cPct = c / totalG
            const fPct = f / totalG
            
            // Calculate arc positions (with small gaps)
            const gap = 0.02 // 2% gap between segments
            const usable = 1 - (gap * 3) // total usable arc space
            const pArc = pPct * usable * circumference
            const cArc = cPct * usable * circumference
            const fArc = fPct * usable * circumference
            const gapArc = gap * circumference
            
            // Progress ring (outer thin ring representing meal completion %)
            const progressRadius = radius + stroke / 2 + 6
            const progressCircumference = 2 * Math.PI * progressRadius
            const progressOffset = progressCircumference - (pct / 100 * progressCircumference)

            // Colors
            const colors = {
              protein: '#22D3EE',   // neon cyan
              carbs: '#4ADE80',     // neon green
              fat: '#F472B6',       // neon pink
            }

            return (
              <div className="relative flex-shrink-0">
                <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="transform -rotate-90">
                  {/* Background ring */}
                  <circle
                    cx={size / 2} cy={size / 2} r={radius}
                    fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth={stroke}
                  />
                  
                  {/* Outer progress ring (completion %) */}
                  <circle
                    cx={size / 2} cy={size / 2} r={progressRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth={2.5}
                  />
                  <circle
                    cx={size / 2} cy={size / 2} r={progressRadius}
                    fill="none"
                    stroke={pct === 100 ? S.green : S.amber}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeDasharray={progressCircumference}
                    strokeDashoffset={progressOffset}
                    style={{ transition: 'stroke-dashoffset 0.8s ease-out', filter: `drop-shadow(0 0 6px ${pct === 100 ? S.green : S.amber})` }}
                  />
                  
                  {(cal > 0 || hasCalculatedMacros) && (
                    <>
                      {/* Protein arc */}
                      <circle
                        cx={size / 2} cy={size / 2} r={radius}
                        fill="none" stroke={colors.protein} strokeWidth={stroke}
                        strokeLinecap="round"
                        strokeDasharray={`${pArc} ${circumference - pArc}`}
                        strokeDashoffset={0}
                        style={{ filter: `drop-shadow(0 0 8px ${colors.protein}80)`, transition: 'stroke-dasharray 0.6s ease-out' }}
                      />
                      {/* Carbs arc */}
                      <circle
                        cx={size / 2} cy={size / 2} r={radius}
                        fill="none" stroke={colors.carbs} strokeWidth={stroke}
                        strokeLinecap="round"
                        strokeDasharray={`${cArc} ${circumference - cArc}`}
                        strokeDashoffset={-(pArc + gapArc)}
                        style={{ filter: `drop-shadow(0 0 8px ${colors.carbs}80)`, transition: 'stroke-dasharray 0.6s ease-out 0.1s' }}
                      />
                      {/* Fat arc */}
                      <circle
                        cx={size / 2} cy={size / 2} r={radius}
                        fill="none" stroke={colors.fat} strokeWidth={stroke}
                        strokeLinecap="round"
                        strokeDasharray={`${fArc} ${circumference - fArc}`}
                        strokeDashoffset={-(pArc + cArc + gapArc * 2)}
                        style={{ filter: `drop-shadow(0 0 8px ${colors.fat}80)`, transition: 'stroke-dasharray 0.6s ease-out 0.2s' }}
                      />
                    </>
                  )}
                </svg>
                {/* Center text */}
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-black text-white leading-none" style={{ fontFamily: "'Outfit', sans-serif" }}>
                    {cal || 0}
                  </span>
                  <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest mt-0.5">
                    {t("kcal")}
                  </span>
                  {pct > 0 && (
                    <span className="text-[10px] font-black mt-1 px-2 py-0.5 rounded-full"
                      style={{ color: pct === 100 ? S.green : S.amber, background: pct === 100 ? 'rgba(16,185,129,0.1)' : 'rgba(245,158,11,0.1)' }}
                    >
                      {pct}% done
                    </span>
                  )}
                </div>
              </div>
            )
          })()}

          {/* Right Side — Stats */}
          <div className="flex-1 w-full space-y-4">
            <div>
              <div className="flex justify-between items-end mb-1">
                <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">
                  {t("Today's Nutrition")}
                </p>
                <p className="text-[10px] font-bold text-zinc-400">
                  {doneItems} / {totalItems} items logged
                </p>
              </div>
              
              {/* Neon Orange Calorie Representation */}
              <div className="relative rounded-xl p-4 overflow-hidden border border-orange-500/20" style={{ background: 'rgba(249, 115, 22, 0.08)' }}>
                <div className="absolute inset-0 opacity-20" style={{ background: 'radial-gradient(circle at 100% 100%, rgba(249, 115, 22, 0.4), transparent 60%)' }} />
                <div className="relative flex items-center justify-between">
                  <div>
                    <h4 className="text-[10px] uppercase font-bold tracking-widest text-orange-500/80 mb-1">{t("Daily Calories")}</h4>
                    <span className="text-2xl font-black text-orange-400" style={{ fontFamily: "'Outfit', sans-serif", textShadow: '0 0 12px rgba(249, 115, 22, 0.4)' }}>
                      {Math.round(dailyTotals.calories)}
                    </span>
                    <span className="text-[10px] font-bold text-zinc-500 ml-1">{t("kcal")}</span>
                  </div>
                  <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: 'rgba(249, 115, 22, 0.15)', boxShadow: 'inset 0 0 10px rgba(249, 115, 22, 0.2), 0 0 15px rgba(249, 115, 22, 0.2)' }}>
                    <span className="text-orange-400 font-bold">⚡</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Macro Stat Cards */}
            {(dailyTotals.calories > 0 || hasCalculatedMacros) && (
              <div className="grid grid-cols-3 gap-2">
                <div className="relative rounded-xl p-3 text-center overflow-hidden" style={{ background: 'rgba(34, 211, 238, 0.06)', border: '1px solid rgba(34, 211, 238, 0.15)' }}>
                  <div className="absolute inset-0 opacity-30" style={{ background: 'radial-gradient(circle at 50% 100%, rgba(34, 211, 238, 0.2), transparent 70%)' }} />
                  <div className="relative">
                    <div className="w-2 h-2 rounded-full mx-auto mb-1.5" style={{ background: '#22D3EE', boxShadow: '0 0 10px rgba(34, 211, 238, 0.8)' }} />
                    <p className="text-lg font-black text-cyan-400" style={{ fontFamily: "'Outfit', sans-serif" }}>
                      {Math.round(dailyTotals.protein)}g
                    </p>
                    <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">{t("Protein")}</p>
                  </div>
                </div>
                <div className="relative rounded-xl p-3 text-center overflow-hidden" style={{ background: 'rgba(74, 222, 128, 0.06)', border: '1px solid rgba(74, 222, 128, 0.15)' }}>
                  <div className="absolute inset-0 opacity-30" style={{ background: 'radial-gradient(circle at 50% 100%, rgba(74, 222, 128, 0.2), transparent 70%)' }} />
                  <div className="relative">
                    <div className="w-2 h-2 rounded-full mx-auto mb-1.5" style={{ background: '#4ADE80', boxShadow: '0 0 10px rgba(74, 222, 128, 0.8)' }} />
                    <p className="text-lg font-black text-green-400" style={{ fontFamily: "'Outfit', sans-serif", textShadow: '0 0 8px rgba(74, 222, 128, 0.4)' }}>
                      {Math.round(dailyTotals.carbs)}g
                    </p>
                    <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">{t("Carbs")}</p>
                  </div>
                </div>
                <div className="relative rounded-xl p-3 text-center overflow-hidden" style={{ background: 'rgba(244, 114, 182, 0.06)', border: '1px solid rgba(244, 114, 182, 0.15)' }}>
                  <div className="absolute inset-0 opacity-30" style={{ background: 'radial-gradient(circle at 50% 100%, rgba(244, 114, 182, 0.2), transparent 70%)' }} />
                  <div className="relative">
                    <div className="w-2 h-2 rounded-full mx-auto mb-1.5" style={{ background: '#F472B6', boxShadow: '0 0 10px rgba(244, 114, 182, 0.8)' }} />
                    <p className="text-lg font-black text-pink-400" style={{ fontFamily: "'Outfit', sans-serif", textShadow: '0 0 8px rgba(244, 114, 182, 0.4)' }}>
                      {Math.round(dailyTotals.fat)}g
                    </p>
                    <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">{t("Fat")}</p>
                  </div>
                </div>
              </div>
            )}

            {pct === 100 && (
              <div className="mt-3 flex items-center gap-2 text-xs font-bold text-emerald-400 bg-emerald-400/10 rounded-lg px-3 py-2 border border-emerald-400/20">
                <span className="text-base">🎉</span> {t("All meals completed — great discipline!")}
              </div>
            )}
          </div>
        </div>
      </div>

      {meals.length === 0 && (
        <div className="text-center py-16 text-zinc-500">
          <p className="text-5xl mb-3">🍽️</p>
          <p className="font-bold text-zinc-400">{t("No diet plan assigned yet")}</p>
          <p className="text-sm">{t("Your coach will assign your plan soon.")}</p>
        </div>
      )}

      {/* Meal cards */}
      <div className="space-y-4">
        {meals.map(meal => {
          const done = isMealDone(meal)

          // Auto-sum meal calories from items if manual isn't present
          let displayCalories = meal.calories
          if (!displayCalories && meal.items && meal.items.some(it => it.calories)) {
            const sum = meal.items.reduce((acc, it) => acc + (parseFloat(it.calories) || 0), 0)
            displayCalories = Math.round(sum).toString()
          }

          return (
            <div
              key={meal.id}
              className="glass-panel rounded-3xl p-5 transition-all duration-300 relative overflow-hidden"
              style={{
                borderLeft: done ? `4px solid ${S.green}` : isMealSkipped(meal) ? `4px solid rgba(245,158,11,0.5)` : 'none',
                opacity: isMealSkipped(meal) ? 0.6 : 1
              }}
            >
              {/* Header */}
              <div className="flex items-start justify-between mb-4 gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span
                      className="text-[10px] font-black px-2 py-0.5 rounded-lg border"
                      style={{
                        background: 'rgba(245, 158, 11, 0.1)',
                        borderColor: 'rgba(245, 158, 11, 0.2)',
                        color: S.amber,
                      }}
                    >
                      {meal.time}
                    </span>
                    {done && (
                      <span
                        className="text-[10px] font-black px-2 py-0.5 rounded-lg border"
                        style={{
                          background: 'rgba(16, 185, 129, 0.1)',
                          borderColor: 'rgba(16, 185, 129, 0.2)',
                          color: S.green,
                        }}
                      >
                        {t("✓ Done")}
                      </span>
                    )}
                    {isMealSkipped(meal) && (
                      <span
                        className="text-[10px] font-black px-2 py-0.5 rounded-lg border"
                        style={{
                          background: 'rgba(245, 158, 11, 0.1)',
                          borderColor: 'rgba(245, 158, 11, 0.2)',
                          color: S.amber,
                        }}
                      >
                        {t("⏭️ Skipped")}
                      </span>
                    )}
                  </div>
                  <h3 className="text-xl font-black text-white">
                    {meal.name}
                  </h3>
                  {displayCalories && (
                    <p className="text-xs text-zinc-500 font-bold mt-0.5">
                      {displayCalories} kcal
                    </p>
                  )}
                </div>
                {meal.macros && (
                  <div className="flex-shrink-0 bg-cyan-400/5 rounded-xl px-3 py-2 text-center border border-cyan-400/20 neon-border-cyan">
                    <p className="text-[11px] font-black text-[#22D3EE] drop-shadow-[0_0_8px_rgba(34,211,238,0.4)] whitespace-nowrap">
                      {meal.macros}
                    </p>
                    <p className="text-[9px] text-cyan-400/40 font-bold uppercase tracking-tighter">{t("macros")}</p>
                  </div>
                )}
              </div>

              {/* Items */}
              <div className="space-y-1.5">
                {meal.items.map((it, idx) => {
                  const k = `${meal.id}|${it.id}`
                  // Support local overrides if client swapped it
                  const currentIt = swappedItemsProps[k] ? { ...it, ...swappedItemsProps[k] } : it
                  const itDone = !!checked[k]
                  return (
                    <div key={it.id} className="flex flex-col group/item">
                      <label
                        className="flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all border border-transparent hover:border-white/5"
                        style={{ background: itDone ? 'rgba(16, 185, 129, 0.1)' : 'rgba(255, 255, 255, 0.03)' }}
                        onClick={() => toggle(meal.id, it.id)}
                      >
                        <div
                          className={`w-5 h-5 flex-shrink-0 rounded-md border-2 flex items-center justify-center transition-all`}
                          style={{
                            background: itDone ? S.green : 'transparent',
                            borderColor: itDone ? S.green : 'rgba(255, 255, 255, 0.1)',
                          }}
                        >
                          {itDone && (
                            <span className="text-white text-[10px] font-black">
                              ✓
                            </span>
                          )}
                        </div>
                        <span
                          className={`flex-1 text-xs font-semibold transition-all ${itDone ? 'line-through text-zinc-500' : 'text-zinc-200'}`}
                        >
                          {currentIt.item}
                        </span>
                        
                        {/* Swap Button */}
                        {currentIt.ingredient_id && !itDone && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation() // prevent checking the box
                              setItemToSwap({ mealId: meal.id, itemIndex: idx, itemData: currentIt, mealTime: meal.time, mealName: meal.name })
                              setSwapModalOpen(true)
                            }}
                            className="flex-shrink-0 px-2 py-1 rounded-lg bg-blue-500/10 text-blue-400 text-[10px] font-bold border border-blue-500/20 hover:bg-blue-500/20 transition-all mr-1 opacity-100"
                          >
                            {t("🔄 Swap")}
                          </button>
                        )}

                        <span
                          className="text-[10px] font-black flex-shrink-0 px-2 py-0.5 rounded-lg border border-amber-500/20"
                          style={{ color: S.amber, background: 'rgba(245, 158, 11, 0.05)' }}
                        >
                          {currentIt.grams}g
                        </span>
                      </label>
                      
                      {/* Sub-item macros if available */}
                      {currentIt.calories != null && currentIt.calories > 0 && !itDone && (
                        <div className="pl-[52px] mt-1 mb-1.5 flex items-center gap-3 text-[10px] font-bold opacity-80 animate-fade-in">
                          <span className="text-amber-400">{currentIt.calories}cal</span>
                          <span className="text-blue-400">{currentIt.protein}P</span>
                          <span className="text-green-400">{currentIt.carbs}C</span>
                          <span className="text-red-400">{currentIt.fat}F</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {meal.notes && (
                <div className="mt-3 pt-3 border-t border-white/4 flex items-start gap-2">
                  <span className="text-base flex-shrink-0">📋</span>
                  <p className="text-xs text-zinc-400">
                    <span className="font-bold text-zinc-300">{t("Coach:")} </span>
                    {meal.notes}
                  </p>
                </div>
              )}

              {/* Meal Status Actions */}
              <div className="mt-4 pt-3 border-t border-white/4 flex items-center gap-2">
                <button
                  onClick={() => {
                    if (mealStatus[meal.id] === 'completed') {
                      setMealStatus(s => { const n = { ...s }; delete n[meal.id]; return n })
                      // Uncheck all items
                      setChecked(c => {
                        const n = { ...c }; meal.items.forEach(it => delete n[`${meal.id}|${it.id}`]); return n
                      })
                    } else {
                      setMealStatus(s => ({ ...s, [meal.id]: 'completed' }))
                      // Check all items
                      setChecked(c => {
                        const n = { ...c }; meal.items.forEach(it => { n[`${meal.id}|${it.id}`] = true }); return n
                      })
                    }
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-black transition-all ${done ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-white/3 text-zinc-400 border border-white/5 hover:bg-emerald-500/10 hover:text-emerald-300'}`}
                >
                  ✅ {done ? 'Completed' : 'Mark Complete'}
                </button>
                <button
                  onClick={() => {
                    if (mealStatus[meal.id] === 'skipped') {
                      setMealStatus(s => { const n = { ...s }; delete n[meal.id]; return n })
                    } else {
                      setMealStatus(s => ({ ...s, [meal.id]: 'skipped' }))
                    }
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${isMealSkipped(meal) ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-white/3 text-zinc-500 border border-white/5 hover:bg-amber-500/10 hover:text-amber-300'}`}
                >
                  {t("⏭️ Skip")}
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {swapModalOpen && itemToSwap && (
        <IngredientSwapModal
          open={swapModalOpen}
          itemToSwap={itemToSwap}
          clientId={plan?.id}
          weeklyDiet={weeklyDiet}
          onClose={() => { setSwapModalOpen(false); setItemToSwap(null) }}
          onConfirmSwap={(mealId, itemId, currentGrams, newIngredient, calculatedGrams, macros) => {
            // Local state override so DietView updates immediately
            const k = `${mealId}|${itemId}`
            setSwappedItemsProps(prev => ({
              ...prev,
              [k]: {
                item: newIngredient.name_en + (newIngredient.brand_name ? ` (${newIngredient.brand_name})` : ''),
                ingredient_id: newIngredient.id,
                grams: calculatedGrams,
                ...macros
              }
            }))
            // We also persist this to the database inside IngredientSwapModal
            setSwapModalOpen(false)
            setItemToSwap(null)
          }}
        />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// SMART INGREDIENT SWAP MODAL (PHASE 5)
// ═══════════════════════════════════════════════════════════════
export function IngredientSwapModal({ open, itemToSwap, weeklyDiet, clientId, onClose, onConfirmSwap }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true)
  const [alternatives, setAlternatives] = useState([])
  const [selectedAlt, setSelectedAlt] = useState(null)
  const [originalIng, setOriginalIng] = useState(null)
  const [saving, setSaving] = useState(false)
  
  // Calculate new macros dynamically for preview
  const previewGrams = useMemo(() => {
    if (!selectedAlt || !originalIng) return 0
    if (selectedAlt.is_custom_swap) return parseFloat(selectedAlt.custom_grams) || 0
    const oldGrams = parseFloat(itemToSwap.itemData.grams) || 0
    // Try to match protein density if > 5g per 100g, else match calories
    const useProteinMatch = originalIng.protein > 5 && selectedAlt.protein > 0
    
    if (useProteinMatch) {
      const oldProtein = (originalIng.protein / 100) * oldGrams
      return Math.round(oldProtein / (selectedAlt.protein / 100))
    } else {
      const oldCals = (originalIng.calories / 100) * oldGrams
      if (selectedAlt.calories <= 0) return oldGrams // fallback
      return Math.round(oldCals / (selectedAlt.calories / 100))
    }
  }, [selectedAlt, originalIng, itemToSwap])

  const previewMacros = useMemo(() => {
    if (!selectedAlt || previewGrams <= 0) return { calories: 0, protein: 0, carbs: 0, fat: 0 }
    return {
      calories: Math.round((selectedAlt.calories / 100) * previewGrams * 10) / 10,
      protein: Math.round((selectedAlt.protein / 100) * previewGrams * 10) / 10,
      carbs: Math.round((selectedAlt.carbs / 100) * previewGrams * 10) / 10,
      fat: Math.round((selectedAlt.fat / 100) * previewGrams * 10) / 10,
    }
  }, [selectedAlt, previewGrams])

  useEffect(() => {
    if (!open || !itemToSwap) return
    async function fetchSubs() {
      setLoading(true)
      const origId = itemToSwap.itemData.ingredient_id
      
      // 1. Get original ingredient
      const { data: orig } = await supabase.from('ingredients').select("*").eq('id', origId).single()
      if (!orig) { setLoading(false); return }
      setOriginalIng(orig)
      // 2. Handle Custom Swaps defined by Admin
      const customSwaps = itemToSwap.itemData.custom_swaps || []
      const customCandidateIds = customSwaps.map(s => s.ingredient_id).filter(Boolean)
      
      if (customCandidateIds.length > 0) {
        const { data: ccData } = await supabase.from('ingredients').select("*").in('id', customCandidateIds)
        if (ccData) {
          const customCandidatesRaw = ccData.map(c => {
             const swapDef = customSwaps.find(s => s.ingredient_id === c.id)
             return { ...c, is_custom_swap: true, custom_grams: swapDef?.grams || 0 }
          })
          setAlternatives(customCandidatesRaw)
        } else {
          setAlternatives([])
        }
        setLoading(false)
        return
      }

      // 3. Query auto-candidates (only if no custom swaps)
      let query = supabase.from('ingredients').select("*").order('common_score', { ascending: false }).limit(20)
      if (orig.category) {
        query = query.eq('category', orig.category)
      } else {
        query = query.gte('protein', Math.max(0, orig.protein - 10))
                     .lte('protein', orig.protein + 10)
      }
      
      const { data: candidates } = await query
      
      if (candidates && candidates.length > 0) {
        const sorted = candidates.filter(i => i.id !== origId)
        setAlternatives(sorted.slice(0, 10))
      } else {
        setAlternatives([])
      }
      setLoading(false)
    }
    fetchSubs()
  }, [open, itemToSwap])

  const handleConfirm = async () => {
    if (!selectedAlt || !clientId) return
    setSaving(true)
    
    // Deep clone weeklyDiet to mutate
    const newDiet = JSON.parse(JSON.stringify(weeklyDiet))
    
    let found = false
    for (const [day, mealsArray] of Object.entries(newDiet)) {
      if (!Array.isArray(mealsArray)) continue
      const mIdx = mealsArray.findIndex(m => m.id === itemToSwap.mealId)
      if (mIdx !== -1) {
        // Update the item
        const item = mealsArray[mIdx].items[itemToSwap.itemIndex]
        if (item) {
          item.item = selectedAlt.name_en + (selectedAlt.brand_name ? ` (${selectedAlt.brand_name})` : '')
          item.ingredient_id = selectedAlt.id
          item.grams = previewGrams.toString()
          Object.assign(item, previewMacros)
          
          // Re-sum meal totals
          const sum = mealsArray[mIdx].items.reduce((acc, it) => {
             acc.calories += parseFloat(it.calories) || 0
             acc.protein += parseFloat(it.protein) || 0
             acc.carbs += parseFloat(it.carbs) || 0
             acc.fat += parseFloat(it.fat) || 0
             return acc
          }, { calories: 0, protein: 0, carbs: 0, fat: 0 })
          
          Object.assign(mealsArray[mIdx], {
            calories: Math.round(sum.calories).toString(),
            protein: Math.round(sum.protein).toString(),
            carbs: Math.round(sum.carbs).toString(),
            fat: Math.round(sum.fat).toString(),
            macros: `${Math.round(sum.protein)}P | ${Math.round(sum.carbs)}C | ${Math.round(sum.fat)}F`
          })
        }
        found = true
        break
      }
    }
    
    if (found) {
      try {
        await saveDietForClient(clientId, newDiet)
      } catch (err) {
        console.error('Error saving swap:', err)
      }
      onConfirmSwap(itemToSwap.mealId, itemToSwap.itemData.id, itemToSwap.itemData.grams, selectedAlt, previewGrams.toString(), previewMacros)
    }
    setSaving(false)
  }

  if (!open || !itemToSwap) return null

  return (
    <Modal open={open} onClose={onClose} title="Smart Substitution" wide>
      <div className="space-y-6">
        {/* Original Item context */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex justify-between items-center">
          <div>
            <p className="text-xs text-zinc-400 font-bold uppercase tracking-widest mb-1">{t("Replacing")}</p>
            <p className="text-lg font-black text-white">{itemToSwap.itemData.item}</p>
            <p className="text-sm font-bold text-amber-500 mt-0.5">{itemToSwap.itemData.grams}g</p>
          </div>
          <div className="text-right">
            <div className="flex gap-2 text-[10px] font-black uppercase mb-1 opacity-60">
              <span className="text-amber-400">{t("Cal")}</span>
              <span className="text-blue-400">{t("Pro")}</span>
              <span className="text-green-400">{t("Carb")}</span>
              <span className="text-pink-400">{t("Fat")}</span>
            </div>
            <div className="flex gap-2 text-sm font-black">
              <span className="text-amber-400 w-6">{itemToSwap.itemData.calories}</span>
              <span className="text-blue-400 w-6">{itemToSwap.itemData.protein}</span>
              <span className="text-green-400 w-6">{itemToSwap.itemData.carbs}</span>
              <span className="text-pink-400 w-6">{itemToSwap.itemData.fat}</span>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-zinc-500 font-bold animate-pulse">
            {t("Finding smart alternatives...")}
          </div>
        ) : alternatives.length === 0 ? (
          <div className="py-10 text-center text-zinc-500 font-bold">
            No suitable alternatives found in this category.
          </div>
        ) : (
          <div>
            <p className="text-xs text-zinc-400 font-bold uppercase tracking-widest mb-3">{t("Top Alternatives")}</p>
            <div className="space-y-2">
              {alternatives.map((alt) => {
                const isSelected = selectedAlt?.id === alt.id
                return (
                  <button
                    key={alt.id}
                    onClick={() => setSelectedAlt(alt)}
                    className={`w-full text-left p-3 rounded-xl flex items-center justify-between transition-all ${isSelected ? 'bg-blue-500/20 shadow-[0_0_15px_rgba(59,130,246,0.3)] border-blue-500' : 'hover:bg-white/10'} ${alt.is_custom_swap && !isSelected ? 'border-amber-500/50 bg-amber-500/5 border-2' : ''} ${!isSelected && !alt.is_custom_swap ? 'border-white/5 bg-white/5 border' : ''} ${isSelected && alt.is_custom_swap ? 'border-2' : ''}`}
                  >
                    <div>
                      {alt.is_custom_swap && (
                        <p className="text-[10px] text-amber-500 font-bold uppercase tracking-widest mb-1 flex items-center gap-1">
                          🌟 Coach Suggested ({alt.custom_grams}g)
                        </p>
                      )}
                      <p className={`font-black ${isSelected ? 'text-blue-400' : 'text-zinc-200'}`}>
                        {alt.name_en} <span className="opacity-70 text-sm ml-1">{alt.name_ar}</span> {alt.brand_name && <span className="opacity-50 text-xs">({alt.brand_name})</span>}
                      </p>
                      <div className="flex gap-3 text-[10px] font-bold mt-1.5 opacity-60">
                        <span className="text-amber-400">{alt.calories} cal/100g</span>
                        <span className="text-blue-400">{alt.protein}p</span>
                        <span className="text-green-400">{alt.carbs}c</span>
                        <span className="text-pink-400">{alt.fat}f</span>
                      </div>
                    </div>
                    {isSelected && (
                      <div className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center shadow-[0_0_8px_rgba(59,130,246,0.8)]">
                        <span className="text-white text-[10px] font-black">✓</span>
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Selected Preview Box */}
        {selectedAlt && (
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4 flex justify-between items-center animate-fade-in relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-r from-blue-500/0 via-blue-500/5 to-blue-500/0 animate-pulse pointer-events-none" />
            <div className="relative">
              <p className="text-xs text-blue-400/70 font-bold uppercase tracking-widest mb-1">{t("New Portion")}</p>
              <p className="text-2xl font-black text-white">{previewGrams}<span className="text-sm text-zinc-500 ml-0.5">g</span></p>
              <p className="text-[10px] font-bold text-blue-400/80 mt-1 max-w-[200px] leading-tight">
                {selectedAlt.is_custom_swap 
                  ? 'Grams and macros specifically provided by your coach.' 
                  : `Auto-calculated to match the ${originalIng?.protein > 5 ? 'protein' : 'calorie'} target of the original item.`}
              </p>
            </div>
            <div className="text-right relative">
              <div className="flex gap-2 text-[10px] font-black uppercase mb-1 opacity-60">
                <span className="text-amber-400">{t("Cal")}</span>
                <span className="text-blue-400">{t("Pro")}</span>
                <span className="text-green-400">{t("Carb")}</span>
                <span className="text-pink-400">{t("Fat")}</span>
              </div>
              <div className="flex gap-2 text-sm font-black">
                <span className="text-amber-400 w-6">{previewMacros.calories}</span>
                <span className="text-blue-400 w-6">{previewMacros.protein}</span>
                <span className="text-green-400 w-6">{previewMacros.carbs}</span>
                <span className="text-pink-400 w-6">{previewMacros.fat}</span>
              </div>
            </div>
          </div>
        )}

        <div className="flex gap-3 justify-end pt-2">
          <Btn variant="ghost" onClick={onClose} disabled={saving}>{t("Cancel")}</Btn>
          <Btn 
            onClick={handleConfirm} 
            disabled={!selectedAlt || saving}
            className={selectedAlt && !saving ? "neon-border-blue" : ""}
            style={selectedAlt && !saving ? { background: '#3B82F6', color: '#fff', boxShadow: '0 0 15px rgba(59,130,246,0.5)' } : {}}
          >
            {saving ? 'Swapping...' : 'Confirm Swap 🔄'}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

// ═══════════════════════════════════════════════════════════════
// MACRO SCALE MODAL (PHASE 5)
// ═══════════════════════════════════════════════════════════════
export function MacroScaleModal({ open, currentCalories, onClose, onConfirmScale }) {
  const { t } = useTranslation();
  const [target, setTarget] = useState(currentCalories.toString())

  if (!open) return null

  return (
    <Modal open={open} onClose={onClose} title="Scale Plan Macros">
      <div className="space-y-4">
        <p className="text-sm text-zinc-400">
          Scaling will adjust the quantities of all ingredients proportionally across the entire week to match your new target for the currently viewed day. The macroscopic split (P/C/F ratio) is perfectly preserved.
        </p>
        
        <div className="grid grid-cols-2 gap-4">
          <div className="bg-white/5 p-4 rounded-xl border border-white/5 text-center">
            <p className="text-xs text-zinc-500 font-bold uppercase mb-1">{t("Current")}</p>
            <p className="text-2xl font-black text-amber-500">{Math.round(currentCalories)}</p>
            <p className="text-[10px] text-zinc-500 font-bold">{t("kcal")}</p>
          </div>
          <div className="bg-cyan-500/10 p-4 rounded-xl border border-cyan-500/20 text-center relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-t from-cyan-500/5 to-transparent pointer-events-none" />
            <p className="text-xs text-cyan-400/80 font-bold uppercase mb-1 relative z-10">{t("Target")}</p>
            <div className="flex items-center justify-center gap-1 relative z-10">
              <input 
                type="number"
                value={target}
                onChange={e => setTarget(e.target.value)}
                className="w-20 bg-transparent text-2xl font-black text-white text-right focus:outline-none focus:text-cyan-400"
                style={{ fontFamily: "'Outfit', sans-serif" }}
                autoFocus
              />
            </div>
            <p className="text-[10px] text-zinc-500 font-bold relative z-10">{t("kcal")}</p>
          </div>
        </div>

        {parseFloat(target) > 0 && parseFloat(target) !== currentCalories && (
          <div className="text-center text-xs font-bold mt-2">
            Scaling effect:{' '}
            <span className={parseFloat(target) > currentCalories ? 'text-green-400' : 'text-red-400'}>
              {parseFloat(target) > currentCalories ? '+' : ''}{(((parseFloat(target) / currentCalories) - 1) * 100).toFixed(1)}%
            </span>
          </div>
        )}

        <div className="flex gap-2 justify-end mt-6">
          <Btn variant="ghost" onClick={onClose}>{t("Cancel")}</Btn>
          <Btn 
            onClick={() => onConfirmScale(parseFloat(target))}
            disabled={!target || parseFloat(target) <= 0 || parseFloat(target) === currentCalories}
            className="neon-border-cyan"
            style={{ background: '#22D3EE', color: '#000', boxShadow: '0 0 15px rgba(34,211,238,0.5)' }}
          >
            {t("Apply Scaling ⚖️")}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

// ═══════════════════════════════════════════════════════════════
// AUTO-GENERATE MEAL MODAL (PHASE 5)
// ═══════════════════════════════════════════════════════════════
export function AutoGenerateMealModal({ open, onClose, onConfirm }) {
  const { t } = useTranslation();
  const [targetCals, setTargetCals] = useState('')
  const [targetP, setTargetP] = useState('')
  const [targetC, setTargetC] = useState('')
  const [targetF, setTargetF] = useState('')
  const [preferences, setPreferences] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleGenerate = async () => {
    const Cals = parseFloat(targetCals) || 0
    const P = parseFloat(targetP) || 0
    const C = parseFloat(targetC) || 0
    const F = parseFloat(targetF) || 0
    
    if (Cals <= 0 && P <= 0 && C <= 0 && F <= 0) {
      return setErrorMsg("Please enter at least one target macro.")
    }
    
    setLoading(true)
    setErrorMsg('')
    
    try {
      const generatedMeal = await generateDietPlan({
        calories: Cals,
        protein: P,
        carbs: C,
        fat: F,
        preferences: preferences
      })
      
      // Give each item a unique ID
      generatedMeal.id = Math.random().toString(36).substring(2, 9)
      generatedMeal.items = (generatedMeal.items || []).map(it => ({
        ...it,
        id: Math.random().toString(36).substring(2, 9)
      }))
      
      onConfirm(generatedMeal)
    } catch (err) {
      console.error(err)
      setErrorMsg(err.message || "Failed to generate meal.")
    } finally {
      setLoading(false)
    }
  }

  if (!open) return null

  return (
    <Modal open={open} onClose={onClose} title="✨ Auto-Generate Meal">
      <div className="space-y-4">
        <p className="text-sm text-zinc-400">
          Enter your desired macronutrient targets for this meal. ChatGPT AI will traverse the ingredient database to build a perfectly macro-matched meal by selecting optimal clean food sources.
        </p>
        
        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm font-bold">
            {errorMsg}
          </div>
        )}
        
        <div className="grid grid-cols-2 gap-3 mb-2">
          <div className="bg-amber-500/10 p-4 rounded-xl border border-amber-500/20 text-center flex flex-col items-center">
            <p className="text-[10px] text-amber-400 font-black uppercase tracking-widest mb-2">{t("Calories")}</p>
            <div className="relative">
              <input type="number" value={targetCals} onChange={e => setTargetCals(e.target.value)} placeholder="0" className="w-20 bg-transparent text-2xl font-black text-white text-center focus:outline-none focus:text-amber-400 border-b-2 border-transparent focus:border-amber-500/50 pb-1" style={{ fontFamily: "'Outfit', sans-serif" }} autoFocus />
              <span className="absolute -right-3 bottom-2 text-xs text-amber-500/50 font-bold">kcal</span>
            </div>
          </div>
          <div className="bg-blue-500/10 p-4 rounded-xl border border-blue-500/20 text-center flex flex-col items-center">
            <p className="text-[10px] text-blue-400 font-black uppercase tracking-widest mb-2">{t("Protein")}</p>
            <div className="relative">
              <input type="number" value={targetP} onChange={e => setTargetP(e.target.value)} placeholder="0" className="w-16 bg-transparent text-2xl font-black text-white text-center focus:outline-none focus:text-blue-400 border-b-2 border-transparent focus:border-blue-500/50 pb-1" style={{ fontFamily: "'Outfit', sans-serif" }} />
              <span className="absolute -right-3 bottom-2 text-xs text-blue-500/50 font-bold">g</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-green-500/10 p-4 rounded-xl border border-green-500/20 text-center flex flex-col items-center">
            <p className="text-[10px] text-green-400 font-black uppercase tracking-widest mb-2">{t("Carbs")}</p>
            <div className="relative">
              <input type="number" value={targetC} onChange={e => setTargetC(e.target.value)} placeholder="0" className="w-16 bg-transparent text-2xl font-black text-white text-center focus:outline-none focus:text-green-400 border-b-2 border-transparent focus:border-green-500/50 pb-1" style={{ fontFamily: "'Outfit', sans-serif" }} />
              <span className="absolute -right-3 bottom-2 text-xs text-green-500/50 font-bold">g</span>
            </div>
          </div>
          <div className="bg-pink-500/10 p-4 rounded-xl border border-pink-500/20 text-center flex flex-col items-center">
            <p className="text-[10px] text-pink-400 font-black uppercase tracking-widest mb-2">{t("Fat")}</p>
            <div className="relative">
              <input type="number" value={targetF} onChange={e => setTargetF(e.target.value)} placeholder="0" className="w-16 bg-transparent text-2xl font-black text-white text-center focus:outline-none focus:text-pink-400 border-b-2 border-transparent focus:border-pink-500/50 pb-1" style={{ fontFamily: "'Outfit', sans-serif" }} />
              <span className="absolute -right-3 bottom-2 text-xs text-pink-500/50 font-bold">g</span>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-2 block">{t("Dietary Preferences (Optional)")}</label>
          <input 
            type="text" 
            value={preferences} 
            onChange={e => setPreferences(e.target.value)} 
            placeholder={t("e.g. High protein, no dairy, prefer chicken...")} 
            className="w-full bg-zinc-900 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-amber-400"
          />
        </div>

        <div className="flex gap-2 justify-end mt-4 pt-4 border-t border-white/5">
          <Btn variant="ghost" onClick={onClose} disabled={loading}>{t("Cancel")}</Btn>
          <Btn 
            onClick={handleGenerate}
            disabled={loading}
            className="neon-border-green bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                {t("Crunching Macros...")}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <span>✨</span> {t("Generate 🚀")}
              </span>
            )}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}



// ═══════════════════════════════════════════════════════════════
// PROGRESSION CHART MODAL
// ═══════════════════════════════════════════════════════════════
export function ProgressionChartModal({ open, onClose, exerciseName, history: initialHistory, exerciseId, clientId }) {
  const { t, lang } = useTranslation();
  // Locale for displayed dates — Arabic month/day names, Latin digits
  const dateLoc = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  useEscape(onClose, open)
  const [fetchedHistory, setFetchedHistory] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (open && !initialHistory && exerciseId && clientId) {
      setLoading(true)
      supabase.from('exercise_logs').select("*")
        .eq('client_id', clientId)
        .eq('exercise_id', exerciseId)
        .order('logged_at', { ascending: true })
        .then(({ data, error }) => {
          if (!error && data) {
            const formatted = {}
            data.forEach(row => {
              if (!formatted[row.logged_at]) formatted[row.logged_at] = []
              formatted[row.logged_at].push({ weight: row.weight, reps: row.reps })
            })
            setFetchedHistory(formatted)
          }
          setLoading(false)
        })
    }
  }, [open, initialHistory, exerciseId, clientId])

  if (!open) return null
  
  const history = initialHistory || fetchedHistory || {}
  const dates = Object.keys(history).sort((a,b) => new Date(a) - new Date(b))

  return createPortal(
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-lg bg-zinc-900 border border-white/10 rounded-2xl p-6"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-xl font-black text-white">{exerciseName} <span className="text-amber-500 font-medium">{t("Progression")}</span></h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-white transition w-8 h-8 rounded-full bg-white/5 flex items-center justify-center">✕</button>
        </div>

        {loading ? (
          <div className="text-center py-10 text-zinc-500 italic font-bold animate-pulse">{t("Fetching history...")}</div>
        ) : dates.length === 0 ? (
          <div className="text-center py-10 text-zinc-500 italic font-bold">{t("No history available to construct chart.")}</div>

        ) : (
          <div className="space-y-5 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
            {(() => {
              const chartData = dates.map(date => {
                const daySets = history[date]
                const maxW = Math.max(...daySets.map(s => Number(s.weight) || 0))
                const volume = daySets.reduce((a, s) => a + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0)
                return {
                  date: new Date(date).toLocaleDateString(dateLoc, { month: 'short', day: 'numeric' }),
                  fullDate: date,
                  maxWeight: maxW || null,
                  volume: Math.round(volume),
                  sets: daySets.length,
                }
              })
              const best = chartData.reduce((b, d) => (d.maxWeight > (b?.maxWeight || 0) ? d : b), null)
              const tipStyle = { background: '#18181B', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, color: '#FAFAFA', fontSize: 12 }

              return (
                <>
                  {best?.maxWeight ? (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                      <span className="text-lg">🏆</span>
                      <div>
                        <p className="text-amber-400 font-black text-sm">{t("Personal best")}: {best.maxWeight} {t('kg')}</p>
                        <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{best.date}</p>
                      </div>
                    </div>
                  ) : null}

                  {/* Max weight per session */}
                  <div>
                    <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-2">{t("Max weight per session (kg)")}</p>
                    <div className="h-40">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 5, right: 8, bottom: 0, left: -18 }}>
                          <XAxis dataKey="date" tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <YAxis domain={['dataMin - 2', 'dataMax + 2']} tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <Tooltip contentStyle={tipStyle} />
                          <Line type="monotone" dataKey="maxWeight" stroke="#F59E0B" strokeWidth={2.5} dot={{ r: 3, fill: '#F59E0B' }} connectNulls name={t("Max weight")} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Volume per session */}
                  <div>
                    <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-2">{t("Volume per session (kg × reps)")}</p>
                    <div className="h-36">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 5, right: 8, bottom: 0, left: -18 }}>
                          <XAxis dataKey="date" tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fill: '#71717A', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <Tooltip contentStyle={tipStyle} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                          <Bar dataKey="volume" fill="#22D3EE" radius={[6, 6, 0, 0]} name={t("Volume")} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Per-session summary */}
                  {chartData.map((d, idx) => (
                    <div key={idx} className="flex justify-between items-center py-2.5 border-b border-white/5 last:border-0 hover:bg-white/5 px-2 rounded-lg transition">
                      <span className="text-zinc-400 font-bold text-sm">{new Date(d.fullDate).toLocaleDateString(dateLoc)}</span>
                      <div className="flex gap-4 items-center">
                        <div className="flex flex-col text-right">
                          <span className="text-zinc-300 font-black text-sm">{d.volume}</span>
                          <span className="text-[9px] text-zinc-500 tracking-wider uppercase font-bold">{t("Volume")}</span>
                        </div>
                        <div className="flex flex-col text-right">
                          <span className="text-amber-400 font-black text-sm">{d.maxWeight} {t('kg')}</span>
                          <span className="text-[9px] text-zinc-500 tracking-wider uppercase font-bold">{t("Max Weight")}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </>
              )
            })()}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════
// WORKOUT HISTORY — month calendar of completed sessions
// ═══════════════════════════════════════════════════════════════
const pad2 = (n) => String(n).padStart(2, '0')

// Epoch ms when a workout session started (local timer preferred).
export function getSessionStartMs(session) {
  if (!session) return 0
  const value = session.localTimerStart || session.startTime
  if (!value) return 0
  return value instanceof Date ? value.getTime() : new Date(value).getTime()
}

// Second-by-second workout clock. Owns its own state so ticking does not
// re-render the whole workout view.
function SessionClock({ startMs }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  if (!startMs) return null
  const secs = Math.max(0, Math.floor((now - startMs) / 1000))
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  return <>{h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`}</>
}

// ─── Rest timer between sets ───────────────────────────────────
const DEFAULT_REST_SECONDS = 90

function fmtRest(ms) {
  const secs = Math.max(0, Math.ceil(ms / 1000))
  return `${pad2(Math.floor(secs / 60))}:${pad2(secs % 60)}`
}

// Tiny clock hook for the rest UI pieces — ticking stays inside them.
function useTicker(intervalMs = 500) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

// Self-ticking countdown ring. Owns its state so the rest countdown does not
// re-render the workout view every second, and stays accurate after
// backgrounding (it counts down from an absolute end time).
function RestCountdown({ endsAt, totalSec, size = 48, strokeWidth = 4, onDone }) {
  const now = useTicker()
  const finishedRef = useRef(false)
  const remainingMs = Math.max(0, endsAt - now)

  useEffect(() => {
    if (remainingMs > 0 || finishedRef.current) return
    finishedRef.current = true
    onDone?.()
  })

  const totalMs = Math.max(1000, totalSec * 1000)
  const r = (size - strokeWidth) / 2
  const c = 2 * Math.PI * r
  const progress = Math.min(1, remainingMs / totalMs)

  return (
    <div className="relative flex items-center justify-center flex-shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="transform -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="stroke-white/10" strokeWidth={strokeWidth} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="#34D399"
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.5s linear', filter: 'drop-shadow(0 0 6px rgba(52,211,153,0.45))' }}
        />
      </svg>
      <span className="absolute font-black text-white tabular-nums" style={{ fontSize: Math.round(size * 0.26) }}>
        {fmtRest(remainingMs)}
      </span>
    </div>
  )
}

// Thin self-ticking progress strip that complements the ring.
function RestProgressBar({ endsAt, totalSec }) {
  const now = useTicker()
  const remainingMs = Math.max(0, endsAt - now)
  const progress = Math.min(1, remainingMs / Math.max(1000, totalSec * 1000))
  return (
    <div className="h-1 w-full bg-white/5">
      <div
        className="h-full bg-emerald-400/80"
        style={{ width: `${progress * 100}%`, transition: 'width 0.5s linear' }}
      />
    </div>
  )
}

// +30s / +60s / Skip — shared by the inline and floating rest UIs.
function RestControls({ onExtend, onSkip }) {
  const { t } = useTranslation()
  const btn = 'px-2.5 py-1.5 rounded-lg text-[11px] font-black transition active:scale-95 whitespace-nowrap'
  return (
    <div className="flex items-center gap-1.5">
      <button onClick={() => onExtend(30)} className={`${btn} bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25`}>
        +30s
      </button>
      <button onClick={() => onExtend(60)} className={`${btn} bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25`}>
        +60s
      </button>
      <button onClick={onSkip} className={`${btn} bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10`}>
        {t('Skip')}
      </button>
    </div>
  )
}

export function WorkoutHistoryModal({ open, onClose, clientId }) {
  const { t, fmt, lang } = useTranslation()
  useEscape(onClose, open)
  // Locale for displayed dates — Arabic month/day names, Latin digits
  const dateLoc = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [monthOffset, setMonthOffset] = useState(0)

  useEffect(() => {
    if (!open || !clientId) return
    let mounted = true
    setLoading(true)
    ;(async () => {
      try {
        const since = new Date()
        since.setDate(since.getDate() - 180)
        const { data } = await supabase
          .from('training_sessions')
          .select('*')
          .eq('client_id', clientId)
          .gte('started_at', since.toISOString())
          .order('started_at', { ascending: false })
        if (mounted) setSessions(data || [])
      } catch (e) {
        console.error('Failed to load workout history:', e)
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [open, clientId])

  if (!open) return null

  const now = new Date()
  const viewMonth = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
  const monthLabel = viewMonth.toLocaleDateString(dateLoc, { month: 'long', year: 'numeric' })
  const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate()
  const firstWeekday = viewMonth.getDay()

  const dayKey = (d) => getLocalDateString(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), d))
  const completedByDay = new Map()
  for (const s of sessions) {
    if (!s.completed_at) continue
    const d = new Date(s.started_at)
    if (d.getFullYear() !== viewMonth.getFullYear() || d.getMonth() !== viewMonth.getMonth()) continue
    const k = getLocalDateString(d)
    completedByDay.set(k, (completedByDay.get(k) || 0) + 1)
  }

  const monthSessions = sessions.filter(s => {
    const d = new Date(s.started_at)
    return d.getFullYear() === viewMonth.getFullYear() && d.getMonth() === viewMonth.getMonth()
  })
  const monthCount = monthSessions.filter(s => s.completed_at).length
  const totalMinutes = monthSessions.reduce(
    (a, s) => (s.completed_at ? a + Math.max(0, Math.round((new Date(s.completed_at) - new Date(s.started_at)) / 60000)) : a),
    0,
  )

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-zinc-900 border border-white/10 rounded-2xl p-6 max-h-[85vh] overflow-y-auto custom-scrollbar"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-5">
          <h3 className="text-xl font-black text-white">📅 {t("Workout History")}</h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-white transition w-8 h-8 rounded-full bg-white/5 flex items-center justify-center">✕</button>
        </div>

        {loading ? (
          <div className="text-center py-10 text-zinc-500 italic font-bold animate-pulse">{t("Loading history...")}</div>
        ) : (
          <>
            {/* Stats */}
            <div className="grid grid-cols-2 gap-3 mb-5">
              <div className="bg-white/3 border border-white/6 rounded-xl p-3 text-center">
                <p className="text-2xl font-black text-emerald-400">{monthCount}</p>
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{t("Workouts this month")}</p>
              </div>
              <div className="bg-white/3 border border-white/6 rounded-xl p-3 text-center">
                <p className="text-2xl font-black text-amber-400">{Math.round(totalMinutes / 60 * 10) / 10}h</p>
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{t("Time trained")}</p>
              </div>
            </div>

            {/* Month nav */}
            <div className="flex items-center justify-between mb-3">
              <button
                onClick={() => setMonthOffset(o => o - 1)}
                disabled={monthOffset <= -6}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white text-xs font-bold transition disabled:opacity-30"
              >
                {lang === 'ar' ? '→' : '←'}
              </button>
              <span className="text-white font-black text-sm">{monthLabel}</span>
              <button
                onClick={() => setMonthOffset(o => Math.min(0, o + 1))}
                disabled={monthOffset >= 0}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white text-xs font-bold transition disabled:opacity-30"
              >
                {lang === 'ar' ? '←' : '→'}
              </button>
            </div>

            {/* Calendar */}
            <div className="grid grid-cols-7 gap-1.5 mb-2">
              {(lang === 'ar' ? ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']).map((d, i) => (
                <div key={i} className="text-center text-[9px] text-zinc-600 font-black uppercase">{d}</div>
              ))}
              {Array.from({ length: firstWeekday }).map((_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1
                const done = (completedByDay.get(dayKey(day)) || 0) > 0
                const isToday = monthOffset === 0 && day === now.getDate()
                return (
                  <div
                    key={day}
                    className={`aspect-square rounded-lg flex items-center justify-center text-xs font-bold ${
                      done
                        ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
                        : 'bg-white/3 text-zinc-600 border border-white/5'
                    } ${isToday ? 'ring-1 ring-amber-400' : ''}`}
                  >
                    {done ? '✓' : day}
                  </div>
                )
              })}
            </div>
            <p className="text-[10px] text-zinc-500 font-bold mb-5">✓ = {t("completed workout")}</p>

            {/* Recent sessions */}
            <div className="space-y-2">
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{t("Recent sessions")}</p>
              {monthSessions.length === 0 ? (
                <EmptyState icon="💪" title={t("No sessions this month")} subtitle={t("Start a workout from your training tab — it will show up here.")} />
              ) : (
                monthSessions.slice(0, 10).map((s, i) => {
                  const start = new Date(s.started_at)
                  const minutes = s.completed_at ? Math.max(0, Math.round((new Date(s.completed_at) - start) / 60000)) : null
                  return (
                    <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/3 border border-white/6">
                      <span className="text-lg">{s.completed_at ? '✅' : '⏳'}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-xs font-bold truncate">{s.day_label || t("Workout")}</p>
                        <p className="text-[10px] text-zinc-500 font-bold">
                          {start.toLocaleDateString(dateLoc, { month: 'short', day: 'numeric' })} · {start.toLocaleTimeString(dateLoc, { hour: '2-digit', minute: '2-digit' })}
                          {minutes !== null ? ` · ${fmt('{n} min', { n: minutes })}` : ` · ${t("in progress")}`}
                        </p>
                      </div>
                      <span className="text-[10px] text-zinc-400 font-black">
                        {s.exercises_done || 0}/{s.exercises_total || 0} {t("exercises")}
                      </span>
                    </div>
                  )
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}

// ─── Day-cycle tracking (day-based plans) ─────────────────────────────
// A "cycle" is one pass through the assigned training days (Day 1 … Day N).
// Days only reset once EVERY assigned day has been completed — never on a
// calendar boundary. A day counts once per cycle; completing the final
// remaining day closes the cycle immediately and starts a fresh one.
function computeDayCycle(completedSessionsAsc, planDayIds) {
  const completed = {} // dayId -> latest completed session row in the current cycle
  let cycleJustCompletedAt = null
  let lastCompletionAt = null
  if (!planDayIds || !planDayIds.length) return { completed, cycleJustCompletedAt, lastCompletionAt }
  for (const s of completedSessionsAsc) {
    const day = s.day_of_week
    if (!planDayIds.includes(day)) continue
    if (completed[day]) continue // already counted in this cycle
    completed[day] = s
    lastCompletionAt = s.started_at
    if (planDayIds.every(id => completed[id])) {
      // All assigned days done — reset immediately, fresh cycle ready
      for (const id of planDayIds) delete completed[id]
      cycleJustCompletedAt = s.started_at
    }
  }
  return { completed, cycleJustCompletedAt, lastCompletionAt }
}

// ═══════════════════════════════════════════════════════════════
// EXERCISE VIEW
// ═══════════════════════════════════════════════════════════════
export function ExerciseView({ plan, user }) {
  const { t, fmt, lang } = useTranslation();
  const { toast } = useToast();
  const MOTIVATIONAL_SENTENCES = [
    "That is what discipline looks like. Stack another win on the month.",
    "Clean work. You showed up, finished the job, and moved the needle.",
    "Every logged set is proof. Keep building the version of you that does not quit.",
    "Strong finish. Your future self is going to thank you for this one.",
    "You did the full work today. Carry that standard into the next session.",
    "Another session banked. Momentum is earned exactly like this.",
    "No shortcuts, no skipped work. That is real progress.",
    "You closed the loop today. Stay consistent and the results have no choice."
  ]
  const WEEK_DEF = useMemo(() => [
    { id: 'sat', label: 'Sat', full: 'Saturday' },
    { id: 'sun', label: 'Sun', full: 'Sunday' },
    { id: 'mon', label: 'Mon', full: 'Monday' },
    { id: 'tue', label: 'Tue', full: 'Tuesday' },
    { id: 'wed', label: 'Wed', full: 'Wednesday' },
    { id: 'thu', label: 'Thu', full: 'Thursday' },
    { id: 'fri', label: 'Fri', full: 'Friday' }
  ], [])

  // Day-based mode detection
  const isDayBased = plan?.training?.some(s => s.dayOfWeek?.startsWith('day'))

  // Cycle Phase calculation
  const is14Day = plan?.training?.some(s => s.dayOfWeek?.startsWith('w1_') || s.dayOfWeek?.startsWith('w2_'));
  
  const currentPhasePrefix = useMemo(() => {
    if (!is14Day) return '';
    const anchorDate = new Date(user?.subscription_start || user?.created_at || new Date());
    const now = new Date();
    const msPerDay = 1000 * 60 * 60 * 24;
    const daysSinceAnchor = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate())) / msPerDay);
    const safeDays = Math.max(0, daysSinceAnchor);
    const isWeek2 = Math.floor(safeDays / 7) % 2 === 1;
    return isWeek2 ? 'w2_' : 'w1_';
  }, [is14Day, user?.subscription_start, user?.created_at])

  // Completed days tracking for day-based mode (cycle-gated, see computeDayCycle)
  const [completedDaysThisWeek, setCompletedDaysThisWeek] = useState({})
  const [cycleJustCompleted, setCycleJustCompleted] = useState(false) // banner: all assigned days just finished
  const [viewingCompletedDay, setViewingCompletedDay] = useState(null) // { dayId, logs, session }
  
  // Refresh trigger — increments when app becomes visible so we re-fetch completion data
  const [refreshTrigger, setRefreshTrigger] = useState(0)
  useEffect(() => {
    const handleVis = () => {
      if (document.visibilityState === 'visible') setRefreshTrigger(k => k + 1)
    }
    document.addEventListener('visibilitychange', handleVis)
    return () => document.removeEventListener('visibilitychange', handleVis)
  }, [])

  // Helper: get today as local YYYY-MM-DD (avoids UTC mismatch for Egypt timezone)
  const getLocalDateStr = (d) => {
    const dt = d || new Date()
    return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`
  }

  // Cycle-gated completion tracking for day-based plans: days only reset once
  // EVERY assigned day has been completed — never on a calendar boundary.
  const fetchCompleted = useCallback(async () => {
    if (!isDayBased || !plan?.id) return
    const planDayIds = (plan?.training || []).filter(s => s.dayOfWeek?.startsWith('day')).map(s => s.dayOfWeek)
    const { data } = await supabase
      .from('training_sessions')
      .select('*')
      .eq('client_id', plan.id)
      .not('completed_at', 'is', null)
      .like('day_of_week', 'day%')
      .order('started_at', { ascending: false })
      .limit(300)
    // Walk the cycle oldest → newest
    const { completed, cycleJustCompletedAt, lastCompletionAt } = computeDayCycle((data || []).slice().reverse(), planDayIds)
    setCompletedDaysThisWeek(completed)
    setCycleJustCompleted(!!cycleJustCompletedAt && (!lastCompletionAt || lastCompletionAt <= cycleJustCompletedAt))
  }, [isDayBased, plan?.id])

  useEffect(() => {
    fetchCompleted()
  }, [fetchCompleted, refreshTrigger])

  const [activeDayId, setActiveDayId] = useState(() => {
    // If a session is already in progress (restored from localStorage below),
    // always land on the day that session belongs to — otherwise the client
    // gets stuck on another day with no way back to the live session.
    try {
      if (plan?.id) {
        const stored = localStorage.getItem(`atf_session_${plan.id}`)
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed && parsed.isActive && parsed.dayId) return parsed.dayId
        }
      }
    } catch { /* corrupted data, ignore */ }
    if (isDayBased) {
      // Default to 'day1' — will be updated once completion data loads
      return 'day1'
    }
    const today = new Date().toLocaleDateString('en-US', { weekday: 'short' }).toLowerCase()
    return WEEK_DEF.find(d => d.id === today) ? today : 'sat'
  })

  // Auto-select the first incomplete day on load and after a session finishes.
  // Never hijacks a day the client picked manually, and never steals the view
  // while a session is live or a completed-day log is open.
  useEffect(() => {
    if (!isDayBased) return
    if (manualDayPickRef.current) return
    if (activeSession || viewingCompletedDay) return
    const dayBlocks = (plan?.training || []).filter(s => s.dayOfWeek?.startsWith('day'))
    const firstIncomplete = dayBlocks.find(b => !completedDaysThisWeek[b.dayOfWeek])
    if (firstIncomplete) {
      setActiveDayId(firstIncomplete.dayOfWeek)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedDaysThisWeek, isDayBased])
  
  // --- localStorage keys ---
  const SESSION_KEY = plan?.id ? `atf_session_${plan.id}` : null
  const INPUTS_KEY = plan?.id ? `atf_inputs_${plan.id}` : null
  const RETRY_KEY = plan?.id ? `atf_retry_queue_${plan.id}` : null

  // --- Restore session from localStorage on mount ---
  const [activeSession, setActiveSession] = useState(() => {
    if (!plan?.id) return null
    try {
      const stored = localStorage.getItem(`atf_session_${plan.id}`)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (parsed && parsed.isActive) {
          // Restore with startTime as a Date object
          return { ...parsed, startTime: new Date(parsed.startTime) }
        }
      }
    } catch (e) { /* corrupted data, ignore */ }
    return null
  })
  const [sessionTimer, setSessionTimer] = useState(() => {
    if (!plan?.id) return 0
    try {
      const stored = localStorage.getItem(`atf_session_${plan.id}`)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (parsed && parsed.isActive && parsed.startTime) {
          return Math.floor((Date.now() - new Date(parsed.startTime).getTime()) / 1000)
        }
      }
    } catch (e) { /* ignore */ }
    return 0
  })
  const [unlockedExId, setUnlockedExId] = useState(null)
  const sessionTimerRef = useRef(null)
  const sessionStartMsRef = useRef(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const autoFinishInFlightRef = useRef(false)
  const manualDayPickRef = useRef(false) // true once the client picks a day tab manually

  const [inputs, setInputs] = useState(() => {
    if (!plan?.id) return {}
    try {
      const stored = localStorage.getItem(`atf_inputs_${plan.id}`)
      if (stored) return JSON.parse(stored)
    } catch (e) { /* ignore */ }
    return {}
  })
  const [savingEx, setSavingEx] = useState(null)
  const [startingSession, setStartingSession] = useState(false) // true while the 12h-cooldown check is in flight
  const [exerciseHistory, setExerciseHistory] = useState({})
  const [saveError, setSaveError] = useState(null) // visual error state for failed saves
  
  // Rest between sets: { exId, setIdx, total, endsAt, isLastSet, nextLabel }
  const [restTimer, setRestTimer] = useState(null)
  const [restDone, setRestDone] = useState(false)
  const restDoneTimeoutRef = useRef(null)
  const [chartEx, setChartEx] = useState(null)
  const [videoEx, setVideoEx] = useState(null)
  const [completionSummary, setCompletionSummary] = useState(null)
  const [lastLoggedSet, setLastLoggedSet] = useState(null) // { exId, setIdx } — drives the "JUST LOGGED" chip

  const playBeep = () => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.frequency.value = 880
      gain.gain.value = 0.3
      osc.start()
      osc.stop(ctx.currentTime + 0.3)
    } catch (e) { /* audio not available */ }
  }

  // ─── Rest between sets ───────────────────────────────────────
  // Inline card between sets, floating bar after the exercise's last set.
  const clearRest = () => {
    if (restDoneTimeoutRef.current) clearTimeout(restDoneTimeoutRef.current)
    setRestDone(false)
    setRestTimer(null)
  }

  const extendRest = (secs) => {
    if (restDoneTimeoutRef.current) clearTimeout(restDoneTimeoutRef.current)
    setRestDone(false)
    setRestTimer(prev => (prev
      ? {
          ...prev,
          total: prev.total + secs,
          endsAt: Math.max(prev.endsAt, Date.now()) + secs * 1000,
        }
      : prev
    ))
  }

  const handleRestFinished = () => {
    playBeep()
    setRestDone(true)
    const finishedEndsAt = restTimer?.endsAt
    restDoneTimeoutRef.current = setTimeout(() => {
      setRestTimer(prev => (prev && prev.endsAt === finishedEndsAt ? null : prev))
      setRestDone(false)
    }, 2200)
  }

  // Starts the rest UI for the set that was just logged. `latestInputs`
  // is the post-log inputs map, used to name the next exercise.
  const startRest = (exId, setIdx, restTime, latestInputs) => {
    const ex = exercises.find(e => e.id === exId)
    const prescribedSets = parseInt(ex?.sets) || 1
    const isLastSet = setIdx >= prescribedSets - 1

    let nextLabel = null
    if (isLastSet) {
      const curExIdx = exercises.findIndex(e => e.id === exId)
      for (let i = curExIdx + 1; i < exercises.length; i++) {
        const nextEx = exercises[i]
        const nextPres = parseInt(nextEx.sets) || 1
        const doneSets = (latestInputs?.[nextEx.id] || []).filter(s => s?.done).length || 0
        if (doneSets < nextPres) {
          nextLabel = nextEx.name
          break
        }
      }
    } else {
      nextLabel = fmt('Set {a} of {b}', { a: setIdx + 2, b: prescribedSets })
    }

    const restSec = Number(restTime) > 0 ? Number(restTime) : DEFAULT_REST_SECONDS
    if (restDoneTimeoutRef.current) clearTimeout(restDoneTimeoutRef.current)
    setRestDone(false)
    setRestTimer({
      exId,
      setIdx,
      total: restSec,
      endsAt: Date.now() + restSec * 1000,
      isLastSet,
      nextLabel,
    })
  }

  // --- Persist session to localStorage whenever it changes ---
  useEffect(() => {
    if (!SESSION_KEY) return
    if (activeSession) {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        ...activeSession,
        startTime: activeSession.startTime instanceof Date ? activeSession.startTime.toISOString() : activeSession.startTime,
        isActive: true
      }))
    } else {
      localStorage.removeItem(SESSION_KEY)
    }
  }, [activeSession, SESSION_KEY])

  // --- Persist inputs to localStorage whenever they change ---
  useEffect(() => {
    if (!INPUTS_KEY) return
    try { localStorage.setItem(INPUTS_KEY, JSON.stringify(inputs)) } catch (e) { /* quota exceeded */ }
  }, [inputs, INPUTS_KEY])

  // --- Session Timer: calculate from startTime (survives backgrounding) ---
  // The tick is coarse (5s) because it only feeds the 4-hour auto-close; the
  // second-by-second display lives in <SessionClock/> which re-renders alone,
  // so the whole 1,500-line view no longer re-renders every second.
  useEffect(() => {
    if (activeSession) {
      const startMs = getSessionStartMs(activeSession)
      sessionStartMsRef.current = startMs
      setSessionTimer(Math.floor((Date.now() - startMs) / 1000))
      sessionTimerRef.current = setInterval(() => {
        setSessionTimer(Math.floor((Date.now() - startMs) / 1000))
      }, 5000)
    } else {
      clearInterval(sessionTimerRef.current)
      sessionStartMsRef.current = 0
      setSessionTimer(0)
    }
    return () => clearInterval(sessionTimerRef.current)
  }, [activeSession])

  // --- Recalculate timer when page becomes visible again (after backgrounding) ---
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && activeSession) {
        const startMs = getSessionStartMs(activeSession)
        setSessionTimer(Math.floor((Date.now() - startMs) / 1000))
        // Also retry any pending exercise logs
        retryPendingLogs()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [activeSession])

  // --- 4-hour max session auto-close ---
  useEffect(() => {
    if (activeSession && sessionTimer >= MAX_SESSION_SECONDS) {
      doFinishSession(true)
    }
  }, [sessionTimer, activeSession])

  // --- Retry queue for failed exercise log saves ---
  const retryPendingLogs = async () => {
    if (!RETRY_KEY) return
    try {
      const stored = localStorage.getItem(RETRY_KEY)
      if (!stored) return
      const queue = JSON.parse(stored)
      if (!Array.isArray(queue) || queue.length === 0) return
      
      const remaining = []
      for (const entry of queue) {
        const { error } = await supabase.from('exercise_logs').insert(entry)
        if (error) {
          remaining.push(entry) // keep in queue for next retry
        }
      }
      if (remaining.length > 0) {
        localStorage.setItem(RETRY_KEY, JSON.stringify(remaining))
      } else {
        localStorage.removeItem(RETRY_KEY)
        setSaveError(null)
      }
    } catch (e) { /* ignore */ }
  }

  // Auto-dismiss save error after 5 seconds
  useEffect(() => {
    if (saveError) {
      const t = setTimeout(() => setSaveError(null), 5000)
      return () => clearTimeout(t)
    }
  }, [saveError])

  const formatTime = (secs) => {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  const getMonthlyWorkoutCount = async () => {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1)

    try {
      const { data, error } = await supabase.rpc('get_leaderboard')
      if (!error && Array.isArray(data)) {
        const self = data.find(row => row.id === plan.id)
        if (self) return self.monthly_sessions || 0
      }
    } catch (e) {
      console.error('Leaderboard monthly count failed:', e)
    }

    const { count, error } = await supabase
      .from('training_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', plan.id)
      .not('completed_at', 'is', null)
      .gte('completed_at', monthStart.toISOString())
      .lt('completed_at', nextMonthStart.toISOString())

    if (error) {
      console.error('Monthly workout count fallback failed:', error)
      return null
    }
    return count || 0
  }

  // Rest countdown ticks inside <RestCountdown/> — no per-second parent
  // re-renders here. Just clean up the "GO!" timeout on unmount.
  useEffect(() => () => {
    if (restDoneTimeoutRef.current) clearTimeout(restDoneTimeoutRef.current)
  }, [])

  // Switching training days cancels any running rest
  useEffect(() => {
    clearRest()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDayId])

  // --- Data Mapping & Navigation ---
  let rawSplits = plan?.training || []
  if (rawSplits.length > 0 && !rawSplits[0].exercises && !rawSplits[0].days) {
    rawSplits = [{ id: 'legacy_split_1', name: 'Legacy Routine', exercises: rawSplits, isBlock: true, dayOfWeek: 'mon', days: [{ id: 's1', sessionType: 'main_session', exercises: rawSplits}] }]
  }

  const flatDays = rawSplits.filter(n => n.isBlock).map(node => {
     const allExercises = (node.days || []).flatMap(session => 
       (session.exercises || []).map(ex => ({
          ...ex,
          sessionType: session.sessionType,
          sessionId: session.id
       }))
     )
     return {
       ...node,
       type: (node.days || []).length > 0 ? 'workout' : 'rest',
       exercises: allExercises,
       sessions: node.days || []
     }
  })

  // Build mappedDays differently for day-based vs weekly mode
  const mappedDays = useMemo(() => {
    if (isDayBased) {
      return flatDays.filter(d => d.dayOfWeek?.startsWith('day')).map((d, i) => ({
        id: d.dayOfWeek,
        dayNumber: i + 1,
        label: d.name || `Day ${i + 1}`,
        full: d.name || `Day ${i + 1}`,
        dayData: d,
        type: d.type,
        isCompleted: !!completedDaysThisWeek[d.dayOfWeek]
      }))
    }
    return WEEK_DEF.map((wd, i) => {
      const targetId = currentPhasePrefix ? `${currentPhasePrefix}${wd.id}` : wd.id;
      let match = flatDays.find(d => d.dayOfWeek === targetId)
      return {
        ...wd,
        dayNumber: i + 1,
        dayData: match || null,
        type: match?.type || 'rest',
        isCompleted: false
      }
    })
  }, [flatDays, WEEK_DEF, currentPhasePrefix, isDayBased, completedDaysThisWeek])

  const activeDay = mappedDays.find(d => d.id === activeDayId)
  const exercises = activeDay?.dayData?.exercises || []

  // The day the live session belongs to — may differ from the day being viewed
  const sessionDay = activeSession ? mappedDays.find(d => d.id === activeSession.dayId) : null
  const sessionExercises = sessionDay?.dayData?.exercises || exercises
  const isViewingOtherDay = !!activeSession && activeDayId !== activeSession.dayId

  // Translated display name for a mapped day (coach-given name wins when present)
  const dayDisplayName = (d) => {
    if (!d) return ''
    if (d.dayData?.name) return d.dayData.name
    if (isDayBased) return fmt('Day {n}', { n: d.dayNumber })
    return t(d.full)
  }

  // Locale for displayed dates — Arabic month/day names, Latin digits
  const dateLoc = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'

  // --- DB History Loader ---
  useEffect(() => {
    if (!plan?.id) return
    const fetchHistory = async () => {
      try {
        const { data, error } = await supabase.from('exercise_logs').select("*").eq('client_id', plan.id).order('logged_at', { ascending: true })
        if (error) throw error
        
        const formatted = {}
        data.forEach(row => {
          if (!formatted[row.exercise_id]) formatted[row.exercise_id] = {}
          if (!formatted[row.exercise_id][row.logged_at]) formatted[row.exercise_id][row.logged_at] = []
          formatted[row.exercise_id][row.logged_at].push({
            weight: row.weight, reps: row.reps, unit: row.unit, done: true
          })
        })
        setExerciseHistory(formatted)
      } catch (err) { console.error('Error fetching exercise history:', err) }
    }
    fetchHistory()
  }, [plan?.id])

  // --- Setup Inputs for Active Day ---
  useEffect(() => {
    if (!exercises.length) return
    const newInputs = { ...inputs }
    const todayStr = getLocalDateStr()
    exercises.forEach(ex => {
      const prescribedSets = parseInt(ex.sets) || 1
      const todayHistory = exerciseHistory[ex.id]?.[todayStr]
      const hasTodayLogs = Array.isArray(todayHistory) && todayHistory.some(s => s && s.done)

      if (!newInputs[ex.id] || (!hasTodayLogs && newInputs[ex.id]?.some(s => s.done))) {
        // (Re)initialize: either first time, or stale done flags from a previous day/week
        newInputs[ex.id] = Array.from({ length: prescribedSets }).map(() => ({ weight: '', reps: '', unit: 'kg', done: false }))
        
        if (Array.isArray(todayHistory)) {
          todayHistory.forEach((h, idx) => {
            if (newInputs[ex.id][idx]) newInputs[ex.id][idx] = { ...newInputs[ex.id][idx], ...h, done: true }
          })
        }
      }
    })
    setInputs(newInputs)
  }, [activeDayId, exercises.length, exerciseHistory, refreshTrigger])

  const getPreviousBest = (exId) => {
    const hist = exerciseHistory[exId]
    if (!hist) return null
    const todayStr = getLocalDateStr()
    const pastDates = Object.keys(hist).filter(d => d !== todayStr).sort((a,b) => new Date(b) - new Date(a))
    if (pastDates.length > 0) {
      const bestDaySets = hist[pastDates[0]]
      const best = bestDaySets.reduce((prev, curr) => (Number(curr.weight) > Number(prev.weight) ? curr : prev), bestDaySets[0])
      return { ...best, date: pastDates[0] }
    }
    return null
  }

  // --- Incomplete workout confirmation state ---
  const [showFinishConfirm, setShowFinishConfirm] = useState(false)
  const [showCooldownModal, setShowCooldownModal] = useState(false)
  const [cooldownUntil, setCooldownUntil] = useState(null)
  const MAX_SESSION_SECONDS = 4 * 60 * 60 // 4 hours
  const COOLDOWN_HOURS = 12

  // --- Session Control Handlers ---
  const handleStartSession = async () => {
    autoFinishInFlightRef.current = false
    setCompletionSummary(null)
    // Capture the day at click time — the client may tap other days while the
    // cooldown check below is in flight, so never read activeDayId after an await.
    const dayId = activeDayId
    const dayLabel = activeDay?.dayData?.name || 'Workout'
    setStartingSession(true)
    try {
      // 12-hour cooldown check
      try {
        // Bypass cooldown for testing
        const testEmails = ['abdulrahmantaha120@gmail.com', 'test@gamil.com']
        if (testEmails.includes(plan?.email) || plan?.email?.includes('test')) {
           // skip cooldown check for testing
        } else {
          const { data: recentSessions } = await supabase
            .from('training_sessions')
            .select('started_at')
            .eq('client_id', plan.id)
            .order('started_at', { ascending: false })
            .limit(1)
          if (recentSessions && recentSessions.length > 0) {
            const lastStart = new Date(recentSessions[0].started_at)
            const hoursSince = (Date.now() - lastStart.getTime()) / (1000 * 60 * 60)
            if (hoursSince < COOLDOWN_HOURS) {
              const nextAvailable = new Date(lastStart.getTime() + COOLDOWN_HOURS * 60 * 60 * 1000)
              setCooldownUntil(nextAvailable)
              setShowCooldownModal(true)
              return
            }
          }
        }
      } catch (e) { console.error('Cooldown check failed', e) }

      const now = new Date()
      // Snap the view back to the day this session belongs to, then go live
      setActiveDayId(dayId)
      setViewingCompletedDay(null)
      setActiveSession({ dayId, startTime: now, localTimerStart: now })
      setSessionTimer(0)
      // Insert session row immediately so the coach can see it live
      try {
        await supabase.from('training_sessions').insert({
          client_id: plan.id,
          day_of_week: dayId,
          day_label: dayLabel,
          exercises_total: exercises.length,
          exercises_done: 0,
          started_at: now.toISOString(),
          completed_at: null
        })
      } catch (e) { console.error('Session start insert failed', e) }
    } finally {
      setStartingSession(false)
    }
  }

  const handleResumeSession = async (session) => {
    autoFinishInFlightRef.current = false
    setCompletionSummary(null)
    setActiveDayId(session.day_of_week)
    setViewingCompletedDay(null)
    const now = new Date()
    setActiveSession({ dayId: session.day_of_week, startTime: session.started_at, localTimerStart: now })
    setSessionTimer(0)
    
    try {
      await supabase.from('training_sessions')
        .update({ completed_at: null })
        .eq('id', session.id)
    } catch (e) { console.error('Failed to resume session in DB', e) }
    
    setCompletedDaysThisWeek(prev => {
      const next = { ...prev }
      delete next[session.day_of_week]
      return next
    })
  }

  // Return the view to the day the live session belongs to (sticky timer bar tap)
  const handleReturnToSessionDay = () => {
    if (!activeSession) return
    manualDayPickRef.current = true
    setViewingCompletedDay(null)
    setActiveDayId(activeSession.dayId)
  }

  // Gate: check completion before finishing
  const handleFinishClick = () => {
    if (sessionAllCompleted) {
      doFinishSession(false, { celebrate: true })
    } else {
      setShowFinishConfirm(true)
    }
  }

  const doFinishSession = async (isAutoClose = false, options = {}) => {
    setShowFinishConfirm(false)
    const startTimeISO = activeSession.startTime instanceof Date ? activeSession.startTime.toISOString() : activeSession.startTime
    
    // Calculate skipped exercises for coach notification
    const skippedExercises = sessionExercises.filter(ex => {
      const todayStr = getLocalDateStr()
      const hist = exerciseHistory[ex.id]?.[todayStr]
      const prescribedSets = parseInt(ex.sets) || 1
      return !(Array.isArray(hist) && hist.filter(s => s && s.done).length >= prescribedSets)
    }).map(ex => ex.name)
    
    // Precise elapsed time at the moment of finishing (the coarse tick may lag)
    const finishedElapsed = Math.max(0, Math.floor((Date.now() - sessionStartMsRef.current) / 1000))
    try {
      // Update the existing session row (inserted on start)
      const updatePayload = {
        completed_at: new Date().toISOString(),
        duration_seconds: finishedElapsed,
        exercises_done: sessionDoneCount
      }
      // Add skipped exercises info for coach visibility
      if (skippedExercises.length > 0) {
        updatePayload.skipped_exercises = skippedExercises
      }
      await supabase.from('training_sessions')
        .update(updatePayload)
        .eq('client_id', plan.id)
        .eq('started_at', startTimeISO)

      if (skippedExercises.length === 0) {
        await supabase.from('users').update({ last_workout_date: new Date().toISOString() }).eq('id', plan.id)
      }
    } catch (e) { console.error('Session finalize failed', e) }
    
    // Retry any pending exercise logs before closing
    await retryPendingLogs()
    
    if (isAutoClose) {
      toast(t('Session ended automatically after 4 hours. Great effort! 💪'), 'success', 6000)
    } else if (options.celebrate) {
      confetti({
        particleCount: 220,
        spread: 100,
        origin: { y: 0.62 },
        colors: ['#F59E0B', '#10B981', '#22D3EE', '#FFFFFF']
      })

      const monthlyWorkouts = await getMonthlyWorkoutCount()
      const motivation = MOTIVATIONAL_SENTENCES[Math.floor(Math.random() * MOTIVATIONAL_SENTENCES.length)]
      setCompletionSummary({
        duration: formatTime(finishedElapsed),
        monthlyWorkouts,
        monthName: new Date().toLocaleDateString(dateLoc, { month: 'long' }),
        motivation
      })
    } else {
      toast(fmt('Great job! Session completed in {time}. 💪', { time: formatTime(finishedElapsed) }), 'success', 6000)
    }
    setActiveSession(null)
    setSessionTimer(0)
    setUnlockedExId(null)
    clearRest()
    // Clear persisted inputs for this day
    if (INPUTS_KEY) localStorage.removeItem(INPUTS_KEY)

    // Refresh cycle-gated completion so the view can advance to the next day
    manualDayPickRef.current = false
    await fetchCompleted()
  }

  // --- Database Save Set Logic ---
  const saveSingleSet = async (exId, setIdx, restTime) => {
    if (!plan?.id) return
    // Never log into the session's day while the client is viewing another day
    if (activeSession && activeDayId !== activeSession.dayId) return
    const curSets = inputs[exId] || []
    const setData = curSets[setIdx]
    if (!setData || !setData.weight || !setData.reps) return

    setSavingEx(`${exId}_${setIdx}`)
    setSaveError(null)
    const todayStr = getLocalDateStr()
    
    const logPayload = {
      client_id: plan.id,
      exercise_id: exId,
      weight: Number(setData.weight),
      reps: parseInt(setData.reps),
      unit: setData.unit || 'kg',
      logged_at: todayStr
    }

    try {
      // Find Session
      let sessionId = null
      if (activeSession) {
        const { data: activeSesh } = await supabase.from('training_sessions')
          .select("id").eq('client_id', plan.id).is('completed_at', null).order('started_at', { ascending: false }).limit(1)
        if (activeSesh?.[0]) sessionId = activeSesh[0].id
      }

      // Log to exercise_logs
      const { error } = await supabase.from('exercise_logs').insert(logPayload)
      if (error) {
        console.error('exercise_logs insert error:', error)
        throw error
      }

      if (sessionId) {
        await supabase.from('training_logs').insert({
          session_id: sessionId, exercise_id: exId, set_index: setIdx,
          weight: Number(setData.weight), reps: parseInt(setData.reps)
        }).then(({ error: tlErr }) => { if (tlErr) console.error('training_logs insert error:', tlErr) })
      }

      // Celebration logic
      try {
        const hist = exerciseHistory[exId]
        if (hist) {
          const pastDates = Object.keys(hist).filter(d => d !== todayStr).sort((a,b) => new Date(b) - new Date(a))
          if (pastDates.length > 0) {
            const prevSets = hist[pastDates[0]]
            const prevSetData = prevSets[setIdx]
            if (prevSetData && prevSetData.weight && prevSetData.reps) {
              const curWeight = Number(setData.weight)
              const curReps = parseInt(setData.reps)
              const prevWeight = Number(prevSetData.weight)
              const prevReps = parseInt(prevSetData.reps)
              
              if (curWeight > prevWeight && curReps >= prevReps * 0.4) {
                const weightInc = Math.round(((curWeight - prevWeight) / prevWeight) * 100)
                const repsDec = prevReps > curReps ? Math.round(((prevReps - curReps) / prevReps) * 100) : 0
                
                confetti({
                  particleCount: 150,
                  spread: 80,
                  origin: { y: 0.6 },
                  colors: ['#F59E0B', '#10B981', '#3B82F6']
                })
                
                setTimeout(() => {
                  if (curReps >= prevReps) {
                    toast(fmt('Insane! You increased the weight by {pct}% and kept or increased the reps! Incredible progress! 🔥', { pct: weightInc }), 'success', 8000)
                  } else {
                    toast(fmt("Great job! You increased the weight by {pct}% with only {drop}% decrease in reps, that's Insane! 💪", { pct: weightInc, drop: repsDec }), 'success', 8000)
                  }
                }, 300)
              }
            }
          }
        }
      } catch (e) { /* ignore celebration errors */ }

      let nextInputs = {}
      setExerciseHistory(prev => {
        const next = JSON.parse(JSON.stringify(prev))
        if (!next[exId]) next[exId] = {}
        if (!next[exId][todayStr]) next[exId][todayStr] = []
        next[exId][todayStr][setIdx] = { ...setData, done: true }
        return next
      })
      
      setInputs(prev => {
        const next = { ...prev }
        if (next[exId] && next[exId][setIdx]) {
          next[exId][setIdx] = { ...next[exId][setIdx], done: true }
        }
        nextInputs = next
        return next
      })

      // Auto-advance
      const prescribedSets = parseInt(exercises.find(e => e.id === exId)?.sets) || 1
      if (setIdx >= prescribedSets - 1) {
        const curExIdx = exercises.findIndex(e => e.id === exId)
        for (let i = curExIdx + 1; i < exercises.length; i++) {
          const nextEx = exercises[i]
          const nextPres = parseInt(nextEx.sets) || 1
          const doneSets = nextInputs[nextEx.id]?.filter(s => s.done).length || 0
          if (doneSets < nextPres) {
            setUnlockedExId(nextEx.id)
            break
          }
        }
      }

      // Rest UI — inline between sets, floating after the last set
      startRest(exId, setIdx, restTime, nextInputs)
    } catch (err) {
      console.error("Error saving set: ", err)
      setSaveError(`Failed to save set — ${err?.message || 'network error'}. Will retry automatically.`)
      // Queue failed log for retry
      if (RETRY_KEY) {
        try {
          const existing = JSON.parse(localStorage.getItem(RETRY_KEY) || '[]')
          existing.push(logPayload)
          localStorage.setItem(RETRY_KEY, JSON.stringify(existing))
        } catch (e) { /* ignore */ }
      }
      // Still mark as done locally so the user can continue their workout
      let nextInputs = {}
      setInputs(prev => {
        const next = { ...prev }
        if (next[exId] && next[exId][setIdx]) {
          next[exId][setIdx] = { ...next[exId][setIdx], done: true }
        }
        nextInputs = next
        return next
      })
      setExerciseHistory(prev => {
        const next = JSON.parse(JSON.stringify(prev))
        if (!next[exId]) next[exId] = {}
        if (!next[exId][todayStr]) next[exId][todayStr] = []
        next[exId][todayStr][setIdx] = { ...setData, done: true }
        return next
      })
      // Rest UI still starts so the flow matches a successful log
      startRest(exId, setIdx, restTime, nextInputs)
    }
    setLastLoggedSet({ exId, setIdx })
    setSavingEx(null)
  }

  const sessionDoneCount = sessionExercises.filter(ex => {
    const todayStr = getLocalDateStr()
    const hist = exerciseHistory[ex.id]?.[todayStr]
    const prescribedSets = parseInt(ex.sets) || 1
    return Array.isArray(hist) && hist.filter(s => s && s.done).length >= prescribedSets
  }).length

  const sessionAllCompleted = sessionExercises.length > 0 && sessionDoneCount === sessionExercises.length

  useEffect(() => {
    if (!activeSession || !sessionAllCompleted || autoFinishInFlightRef.current) return
    autoFinishInFlightRef.current = true
    clearRest()
    doFinishSession(false, { celebrate: true }).finally(() => {
      autoFinishInFlightRef.current = false
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession, sessionAllCompleted])

  // ─── "Final set" emphasis ─────────────────────────────────────────
  // Makes the workout's finish line impossible to miss: the last set of the
  // last exercise, and the true last remaining set of the day.
  const dayExerciseList = (activeDay?.dayData?.sessions || []).flatMap(s => s.exercises || [])
  const todayStrForEmphasis = getLocalDateStr()
  const doneSetsOf = (ex) => {
    const hist = exerciseHistory[ex.id]?.[todayStrForEmphasis]
    return Array.isArray(hist) ? hist.filter(s => s && s.done).length : 0
  }
  const pendingSetCount = dayExerciseList.reduce(
    (acc, ex) => acc + Math.max(0, (parseInt(ex.sets) || 1) - doneSetsOf(ex)),
    0
  )
  const lastExerciseId = dayExerciseList.length ? dayExerciseList[dayExerciseList.length - 1].id : null
  const lastRemainingExerciseId = ([...dayExerciseList].reverse().find(ex => doneSetsOf(ex) < (parseInt(ex.sets) || 1)) || {}).id || null

  return (
    <div className={`space-y-4 ${activeSession ? 'pb-32' : 'pb-8'}`}>
      
      {/* Save Error Banner */}
      {saveError && (
        <div className="sticky top-0 z-50 mx-2 px-4 py-3 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center gap-3 animate-slide-down">
          <span className="text-lg">⚠️</span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-red-400">{saveError}</p>
          </div>
          <button onClick={() => { retryPendingLogs(); setSaveError(null) }} className="text-xs font-black text-red-400 bg-red-500/20 px-3 py-1.5 rounded-lg hover:bg-red-500/30 transition uppercase tracking-widest whitespace-nowrap">
            {t("Retry Now")}
          </button>
        </div>
      )}
      
      {/* HISTORY BUTTON + DAY NAVIGATION TABS */}
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{t("Training Days")}</p>
        <button
          onClick={() => setHistoryOpen(true)}
          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white text-[11px] font-bold transition"
        >
          📅 {t("Workout History")}
        </button>
      </div>
      <WorkoutHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} clientId={plan?.id} />
      {mappedDays.length > 0 && (
        <div className={`flex gap-2 overflow-x-auto pb-2 mb-4 scrollbar-hide snap-x`}>
          {mappedDays.map((d) => {
            const isDayComplete = isDayBased ? d.isCompleted : false
            const sessionData = isDayBased ? completedDaysThisWeek[d.id] : null
            const isDayIncomplete = sessionData ? (sessionData.exercises_done < sessionData.exercises_total) : false
            const isActive = activeDayId === d.id
            const isSessionDay = !!activeSession && activeSession.dayId === d.id
            const isDisabled = startingSession

            const handleDayClick = async () => {
              if (isDisabled) return
              manualDayPickRef.current = true
              // Day-based completed day: show read-only log view
              if (isDayBased && isDayComplete && !isActive) {
                const session = completedDaysThisWeek[d.id]
                if (session) {
                  const sessionDate = session.started_at?.split('T')[0]
                  const { data: logs } = await supabase
                    .from('exercise_logs')
                    .select('*')
                    .eq('client_id', plan.id)
                    .eq('logged_at', sessionDate)
                    .order('created_at', { ascending: true })
                  setViewingCompletedDay({
                    dayId: d.id,
                    dayName: dayDisplayName(d),
                    session,
                    logs: logs || [],
                    exercises: d.dayData?.exercises || [],
                    isIncomplete: isDayIncomplete
                  })
                }
                return
              }
              setViewingCompletedDay(null)
              setActiveDayId(d.id)
            }

            return (
              <button
                key={d.id}
                onClick={handleDayClick}
                disabled={isDisabled}
                className={`snap-start flex-shrink-0 flex flex-col items-center justify-center py-3 rounded-2xl border transition-all ${
                  isDayBased ? 'min-w-[80px] px-3' : 'min-w-[70px] px-2'
                } ${
                  isActive && !isDayComplete
                    ? 'border-transparent bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                    : isDayIncomplete
                      ? 'border-red-500/50 bg-red-500/10 text-red-400 shadow-md shadow-red-500/10'
                      : isDayComplete
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-md shadow-emerald-500/10'
                        : 'bg-zinc-900 border-white/6 text-zinc-400 hover:bg-white/5'
                } ${isSessionDay && !isActive ? 'ring-2 ring-amber-400 animate-pulse' : ''} ${isDisabled ? 'opacity-30 cursor-not-allowed' : ''}`}
              >
                {isDayBased ? (
                  <>
                    <span className="text-[10px] font-black uppercase tracking-widest opacity-80 mb-0.5">
                      {fmt('Day {n}', { n: d.dayNumber })}
                    </span>
                    <span className={`text-xs font-bold truncate max-w-[72px] ${isDayComplete ? 'text-emerald-300' : ''}`}>
                      {dayDisplayName(d)}
                    </span>
                    {isDayComplete && <span className="text-sm mt-0.5">✅</span>}
                    {!isDayComplete && d.type === 'workout' && <span className="text-sm mt-0.5">🏋️</span>}
                    {!isDayComplete && d.type !== 'workout' && <span className="text-sm mt-0.5">🛌</span>}
                  </>
                ) : (
                  <>
                    <span className="text-[10px] font-black uppercase tracking-widest opacity-80 mb-1">{t(d.label)}</span>
                    <span className="text-xl">{d.type === 'workout' ? '🏋️' : d.type === 'active_resting' ? '🏃‍♂️' : '🛌'}</span>
                  </>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* All assigned days completed (day-based) — cycle complete, days reset */}
      {isDayBased && cycleJustCompleted && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 text-center animate-fade-in mb-4">
          <span className="text-3xl block mb-2">🎉</span>
          <h3 className="text-lg font-black text-emerald-400">{t("All Days Complete!")}</h3>
          <p className="text-sm text-zinc-400 mt-1">{t("You finished every training day — your days have reset. Start the next round whenever you're ready!")}</p>
        </div>
      )}

      {/* Viewing another day while a session is live — clear way back */}
      {isViewingOtherDay && activeSession && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-center gap-3 animate-fade-in">
          <span className="text-2xl">⏱️</span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-black text-amber-400">{t("Session in progress")}</p>
            <p className="text-xs text-zinc-300">
              {fmt("Tap the timer bar below to return to {day} and continue logging.", { day: dayDisplayName(sessionDay) })}
            </p>
          </div>
          <Btn onClick={handleReturnToSessionDay} size="sm" className="bg-amber-500 text-black font-black flex-shrink-0">
            {t("↩ Back to session")}
          </Btn>
        </div>
      )}

      {/* SESSION HEADER / ACTIVE TRACKER */}
      <div className="rounded-2xl border border-white/6 p-5 relative overflow-hidden" style={{ background: 'rgba(24, 24, 27, 0.4)', backdropFilter: 'blur(12px)' }}>
        <div className="flex justify-between items-center relative z-10">
          <div>
            <h2 className="text-xl font-black text-white">{activeDay?.dayData?.name || fmt('{day} Routine', { day: dayDisplayName(activeDay) })}</h2>
            <p className="text-sm text-zinc-400 uppercase font-bold tracking-widest mt-1">
              {activeDay?.type ? t(String(activeDay.type).replace('_', ' ')) : ''}
            </p>
          </div>
          
          {!activeSession && activeDay?.type !== 'rest' && exercises.length > 0 && (
            <Btn onClick={handleStartSession} className="neon-border-green bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20">
              {t("▶️ Start Session")}
            </Btn>
          )}

          {activeSession && (
            <div className="px-3 py-1.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 font-bold uppercase tracking-widest animate-pulse flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-red-500"></div> {t("Session Live")}
            </div>
          )}
        </div>
      </div>

      {exercises.length === 0 && (
        <div className="text-center py-16 text-zinc-500">
          <p className="text-5xl mb-3">{activeDay?.type === 'rest' ? '🛌' : '🏋️'}</p>
          <p className="font-bold text-zinc-400">
            {activeDay?.type === 'rest' ? t('Rest Day. Take it easy.') : t('No exercises planned.')}
          </p>
        </div>
      )}

      <div className="space-y-6">
        {(activeDay?.dayData?.sessions || []).map(session => {
          const typeDef = SESSION_TYPES.find(st => st.id === session.sessionType) || SESSION_TYPES[0];
          const sessionExercises = session.exercises || [];
          if (sessionExercises.length === 0) return null;

          return (
            <div key={session.id} className={`rounded-3xl p-1 transition-all duration-300 ${typeDef.colorClass}`}>
              <div className="bg-black/40 backdrop-blur-xl rounded-[22px] p-4">
                <h3 className="text-sm font-black uppercase tracking-widest mb-4 flex items-center gap-2 opacity-90">
                  ⚡ {t(typeDef.label)} <span className="text-[10px] ml-auto bg-black/50 px-2 py-1 rounded shadow-inner">{fmt('{n} Exercises', { n: sessionExercises.length })}</span>
                </h3>
                <div className="space-y-3">
                  {sessionExercises.map((ex, i) => {
                    const vidSrc = ex.videoUrl || ex.video || ex.url;
                    const hasVideo = !!getEmbedUrl(vidSrc)
                    const todayStr = getLocalDateStr()
                    const todayHist = exerciseHistory[ex.id]?.[todayStr]
                    const prescribedSets = parseInt(ex.sets) || 1
                    const isDone = Array.isArray(todayHist) && todayHist.filter(s => s && s.done).length >= prescribedSets
                    const curEx = { ...ex, videoUrl: vidSrc };

                    const isUnlocked = unlockedExId === ex.id

                    return (
                      <div
                        key={ex.id}
                        className="glass-panel rounded-2xl p-5 transition-all duration-300 relative overflow-hidden bg-white/5 border-white/5 shadow-none"
                        style={{
                          borderLeft: isDone ? `4px solid ${activeSession && isUnlocked ? '#3b82f6' : '#10B981'}` : 'none',
                          opacity: (!activeSession || isUnlocked || isDone) ? 1 : 0.6
                        }}
                      >
                        {/* Finish-line banner — only the very last set remains */}
                        {ex.id === lastRemainingExerciseId && pendingSetCount === 1 && (
                          <div className="mb-3 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/25 to-red-500/25 border border-amber-500/50 text-center animate-pulse">
                            <p className="text-sm font-black text-amber-300">🔥 {t("ONE SET LEFT — THE LAST ONE!")}</p>
                          </div>
                        )}
                        <div className="flex items-start gap-4">
                          <div
                            className="w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-xl font-black text-sm shadow-inner"
                            style={
                              isDone
                                ? { background: '#10B981', color: 'white' }
                                : { background: 'rgba(0,0,0,0.5)', color: '#FBBF24' }
                            }
                          >
                            {isDone ? '✓' : i + 1}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <h4 className={`font-black text-base ${isDone ? 'text-emerald-400' : 'text-white'}`}>
                                {ex.name}
                              </h4>
                              {ex.id === lastRemainingExerciseId && !isDone && (
                                <span className="text-[9px] font-black uppercase tracking-widest bg-red-500/20 text-red-300 border border-red-500/40 px-2 py-0.5 rounded-full">
                                  {t("Last Exercise")}
                                </span>
                              )}
                              
                              {activeSession && !isViewingOtherDay && !isDone && !isUnlocked && (
                                 <Btn variant="outline" size="sm" onClick={() => setUnlockedExId(ex.id)} className="border-blue-500/50 text-blue-400 hover:bg-blue-500/10 shadow-inner">
                                   {t("🏋️ Do this now")}
                                 </Btn>
                              )}
                              
                              {hasVideo && (
                                <button
                                  onClick={() => setVideoEx(curEx)}
                                  className="text-xs font-black px-2 py-0.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500 transition-transform active:scale-95 shadow-inner"
                                >
                                  {t("▶ Watch")}
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-1.5 mb-1.5 opacity-80">
                              <Tag color="slate">{fmt('{sets} sets × {reps} reps', { sets: ex.sets, reps: ex.reps })}</Tag>
                              <Tag color="amber">{fmt('RIR {n}', { n: ex.rir })}</Tag>
                              {ex.restTime && <Tag color="green">⏱ {fmt('Rest {n}s', { n: ex.restTime })}</Tag>}
                              <button
                                onClick={(e) => {
                                   e.stopPropagation()
                                   setChartEx(ex)
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-xs font-bold bg-white/5 text-cyan-400 border-cyan-400/20 active:scale-95 hover:bg-cyan-400/10 shadow-inner"
                              >
                                {t("📈 Progression")}
                              </button>
                            </div>
                            
                            {ex.notes && <p className="text-xs text-zinc-500 italic mb-2">{ex.notes}</p>}
                          </div>
                        </div>
                            
                        {/* Validation & Multi-Set Logs */}
                        <div className="mt-4 space-y-2 bg-black/40 rounded-xl p-3 border border-white/5 relative shadow-inner">
                              {isViewingOtherDay && (
                                <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 backdrop-blur-sm rounded-xl text-center px-4">
                                  <span className="text-sm font-black text-amber-400 uppercase tracking-widest flex items-center gap-2 drop-shadow-lg">
                                     {t("⏱ Session in progress — tap the timer bar to go back")}
                                  </span>
                                </div>
                              )}
                              {!isViewingOtherDay && !activeSession && !isDone && (
                                <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50 backdrop-blur-sm rounded-xl">
                                  <span className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 drop-shadow-lg">
                                     {t("🔒 Session Not Started")}
                                  </span>
                                </div>
                              )}
                              {!isViewingOtherDay && activeSession && !isUnlocked && !isDone && (
                                <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50 backdrop-blur-[2px] rounded-xl cursor-not-allowed text-center px-4">
                                  <span className="text-sm font-black text-blue-400 uppercase tracking-widest flex items-center gap-2 drop-shadow-lg">
                                     {t('Click "Do this now" to unlock')}
                                  </span>
                                </div>
                              )}

                              <div className="flex items-center justify-between px-1">
                                 <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">{t("Exercise Logs")}</span>
                                 {(() => {
                                    const prev = getPreviousBest(ex.id)
                                    if (!prev) return <span className="text-[10px] text-zinc-500">{t("No previous history")}</span>
                                    const daysDiff = Math.floor((new Date(getLocalDateStr()) - new Date(prev.date)) / (1000*60*60*24))
                                    const dateLabel = daysDiff <= 7 ? t('Last week') : new Date(prev.date).toLocaleDateString(dateLoc, { day: 'numeric', month: 'short' })
                                    return (
                                      <span className="text-[10px] text-zinc-400 font-medium">
                                        {t("Best")} <span className="text-zinc-500">({dateLabel})</span>: <strong className="text-zinc-300">{prev.weight}{prev.unit || 'kg'} × {prev.reps}</strong>
                                      </span>
                                    )
                                 })()}
                              </div>

                              {(inputs[ex.id] || []).map((setData, sIdx) => {
                                // Anti-cheat strict ordering logic:
                                const isPrevSetDone = sIdx === 0 || inputs[ex.id][sIdx - 1]?.done
                                const isRowLocked = (!isPrevSetDone || setData.done) && !isDone
                                const canSave = isPrevSetDone && !setData.done && setData.weight && setData.reps

                                // Final-set emphasis flags
                                const isFinalSetOfFinalExercise = !setData.done && ex.id === lastExerciseId && sIdx === (parseInt(ex.sets) || 1) - 1
                                const isFinishLineSet = isFinalSetOfFinalExercise && pendingSetCount === 1
                                const isJustLogged = !!lastLoggedSet && lastLoggedSet.exId === ex.id && lastLoggedSet.setIdx === sIdx
                                
                                // Get previous workout's set data + date
                                let prevSessionSet = null
                                let prevSetDate = null
                                const hist = exerciseHistory[ex.id]
                                if (hist) {
                                  const curDateStr = getLocalDateStr()
                                  const pastDates = Object.keys(hist).filter(d => d !== curDateStr).sort((a,b) => new Date(b) - new Date(a))
                                  if (pastDates.length > 0) {
                                    prevSessionSet = hist[pastDates[0]][sIdx]
                                    prevSetDate = pastDates[0]
                                  }
                                }

                                return (
                                  <Fragment key={sIdx}>
                                  <div className={`rounded-xl p-3 sm:p-4 relative shadow-inner flex flex-col gap-3 transition-all duration-300 ${
                                    isFinishLineSet
                                      ? 'bg-amber-500/15 border-2 border-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.45)]'
                                      : isFinalSetOfFinalExercise
                                        ? 'bg-amber-500/10 border-2 border-amber-500/60 shadow-[0_0_16px_rgba(245,158,11,0.25)]'
                                        : isJustLogged
                                          ? 'bg-emerald-500/10 border border-emerald-500/40'
                                          : 'bg-white/5 border border-white/4'
                                  }`}>
                                    {(isFinalSetOfFinalExercise || isJustLogged) && (
                                      <div className="flex items-center gap-2 flex-wrap">
                                        {isFinalSetOfFinalExercise && (
                                          <span className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full ${isFinishLineSet ? 'bg-gradient-to-r from-amber-400 to-red-500 text-white animate-pulse' : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'}`}>
                                            🏁 {isFinishLineSet ? t("FINAL SET — FINISH STRONG!") : t("FINAL SET")}
                                          </span>
                                        )}
                                        {isJustLogged && (
                                          <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                                            ✓ {t("Just Logged")}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    <div className="flex items-start gap-3">
                                      {/* Set Indicator */}
                                      <div className={`w-10 mt-5 text-center text-[11px] leading-tight font-black ${setData.done ? 'text-emerald-500' : isRowLocked ? 'text-zinc-600' : 'text-amber-500'}`}>
                                        {fmt('Set {n}', { n: sIdx + 1 })}
                                      </div>
                                      
                                      {/* Inputs Container */}
                                      <div className="flex-1 flex flex-col gap-2">
                                        {/* Per-set previous history — always visible */}
                                        {prevSessionSet && prevSessionSet.weight && prevSessionSet.reps && (() => {
                                          const daysDiff = Math.floor((new Date(getLocalDateStr()) - new Date(prevSetDate)) / (1000*60*60*24))
                                          const dateLabel = daysDiff <= 7 ? t('Last week') : new Date(prevSetDate).toLocaleDateString(dateLoc, { day: 'numeric', month: 'short' })
                                          return (
                                            <div className="text-[11px] text-zinc-400 font-medium px-1 flex items-center gap-1.5">
                                              <span className="text-zinc-500">({dateLabel})</span>
                                              <strong className="text-zinc-300">{prevSessionSet.weight}{prevSessionSet.unit || 'kg'} × {prevSessionSet.reps}</strong>
                                            </div>
                                          )
                                        })()}

                                        <div className="flex gap-3">
                                          {/* Weight 50% */}
                                          <div className="flex-1 flex flex-col gap-1.5">
                                            <div className="flex justify-between items-center px-1 h-8">
                                              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">{t("Weight")}</span>
                                              <button
                                                onClick={() => {
                                                  if (isRowLocked) return;
                                                  setInputs(p => {
                                                    const next = { ...p }
                                                    next[ex.id][sIdx].unit = (setData.unit || 'kg') === 'kg' ? 'lbs' : 'kg'
                                                    return next
                                                  })
                                                }}
                                                disabled={isRowLocked}
                                                className={`flex items-center rounded-lg p-0.5 text-[11px] font-black tracking-wider transition-colors ${
                                                  isRowLocked ? 'bg-black/30 text-zinc-600 cursor-not-allowed border border-white/5' : 'bg-black/40 text-zinc-400 border border-white/10 cursor-pointer shadow-inner'
                                                }`}
                                              >
                                                <span className={`px-2 py-1 rounded-md transition-all ${(!setData.unit || setData.unit === 'kg') ? 'bg-amber-500 text-black shadow-sm' : 'hover:text-white'}`}>{t('KG')}</span>
                                                <span className={`px-2 py-1 rounded-md transition-all ${setData.unit === 'lbs' ? 'bg-amber-500 text-black shadow-sm' : 'hover:text-white'}`}>{t('LB')}</span>
                                              </button>
                                            </div>
                                            <input 
                                              type="number" 
                                              placeholder="0" 
                                              disabled={isRowLocked}
                                              className={`w-full px-3 py-2.5 text-sm rounded-xl border focus:outline-none transition-colors ${
                                                isRowLocked ? 'bg-black/30 text-zinc-600 border-white/5 cursor-not-allowed' : 'bg-black text-white placeholder-zinc-700 focus:border-amber-400 border-white/10 shadow-inner'
                                              }`}
                                              value={setData.weight}
                                              onChange={e => setInputs(p => {
                                                const next = { ...p }
                                                next[ex.id][sIdx].weight = e.target.value
                                                return next
                                              })}
                                            />
                                          </div>

                                          {/* Reps 50% */}
                                          <div className="flex-1 flex flex-col gap-1.5">
                                            <div className="flex items-center px-1 h-8">
                                              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">{t("Reps")}</span>
                                            </div>
                                            <input 
                                              type="number" 
                                              placeholder="0" 
                                              disabled={isRowLocked}
                                              className={`w-full px-3 py-2.5 text-sm rounded-xl border focus:outline-none transition-colors ${
                                                isRowLocked ? 'bg-black/30 text-zinc-600 border-white/5 cursor-not-allowed' : 'bg-black text-white placeholder-zinc-700 focus:border-amber-400 border-white/10 shadow-inner'
                                              }`}
                                              value={setData.reps}
                                              onChange={e => setInputs(p => {
                                                const next = { ...p }
                                                next[ex.id][sIdx].reps = e.target.value
                                                return next
                                              })}
                                            />
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                    
                                    {/* Log Set Button */}
                                    <button
                                      onClick={() => saveSingleSet(ex.id, sIdx, ex.restTime)}
                                      disabled={savingEx === `${ex.id}_${sIdx}` || setData.done || !canSave}
                                      className={`w-full rounded-xl font-black transition-all shadow-md ${
                                        setData.done
                                          ? 'px-4 py-3 sm:py-2.5 text-sm bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 cursor-not-allowed'
                                          : !canSave
                                            ? 'px-4 py-3 sm:py-2.5 text-sm bg-zinc-800 text-zinc-600 cursor-not-allowed border border-white/5 shadow-none'
                                            : isFinishLineSet
                                              ? 'px-4 py-4 text-base bg-gradient-to-r from-amber-400 to-red-500 text-white shadow-red-500/30 hover:scale-102 active:scale-95'
                                              : 'px-4 py-3 sm:py-2.5 text-sm bg-amber-400 text-zinc-900 shadow-amber-400/20 hover:scale-102 active:scale-95'
                                      }`}
                                    >
                                      {savingEx === `${ex.id}_${sIdx}` ? '...' : setData.done ? t('✓ Done') : isFinishLineSet ? t('🔥 Finish Workout') : t('Log Set')}
                                    </button>
                                  </div>

                                  {/* Rest UI — appears between this set and the next one */}
                                  {restTimer && !restTimer.isLastSet && restTimer.exId === ex.id && restTimer.setIdx === sIdx && (
                                    <div className="relative overflow-hidden rounded-xl border border-emerald-500/30 bg-emerald-500/10 shadow-lg shadow-emerald-500/10 animate-slide-up-fade">
                                      <RestProgressBar endsAt={restTimer.endsAt} totalSec={restTimer.total} />
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
                                        <RestCountdown
                                          key={restTimer.endsAt}
                                          endsAt={restTimer.endsAt}
                                          totalSec={restTimer.total}
                                          size={44}
                                          onDone={handleRestFinished}
                                        />
                                        <div className="flex-1 min-w-[110px]">
                                          {restDone ? (
                                            <p className="font-black text-emerald-400 text-base">{t('GO! 🔥')}</p>
                                          ) : (
                                            <>
                                              <p className="text-emerald-300 font-black text-sm leading-tight">{t('Rest')}</p>
                                              <p className="text-emerald-400/70 text-xs font-semibold leading-tight">{t('Next')}: {restTimer.nextLabel}</p>
                                            </>
                                          )}
                                        </div>
                                        <div className="ml-auto">
                                          <RestControls onExtend={extendRest} onSkip={clearRest} />
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                  </Fragment>
                                )
                                })}
                              </div>
                            </div>
                          )
                        })}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* STICKY ACTIVE SESSION BANNER — tapping it returns to the session day */}
      {activeSession && createPortal(
        <div className="fixed left-0 right-0 z-[60] p-4 animate-slide-up" style={{ bottom: '76px', backdropFilter: 'blur(20px)' }}>
           <div className="absolute inset-0 bg-black border-t border-white/10" />
           <div className="max-w-xl mx-auto flex items-center justify-between relative gap-3">
              <button
                 onClick={handleReturnToSessionDay}
                 title={fmt("Tap to return to {day}", { day: dayDisplayName(sessionDay) })}
                 className="flex items-center gap-3 flex-1 min-w-0 rounded-xl px-1 py-1 transition active:scale-95 hover:bg-white/5"
              >
                 <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-500/50 flex items-center justify-center animate-pulse flex-shrink-0">
                    <span className="text-xl">⏱️</span>
                 </div>
                 <div className="min-w-0">
                    <p className="text-[10px] font-bold text-amber-500 uppercase tracking-widest">{t("Active Workout")}</p>
                    <p className="text-2xl font-black text-white leading-none" style={{ fontFamily: "'Outfit', sans-serif" }}>
                       <SessionClock startMs={getSessionStartMs(activeSession)} />
                    </p>
                    <p className={`text-[11px] font-bold truncate ${isViewingOtherDay ? 'text-amber-400 animate-pulse' : 'text-zinc-400'}`}>
                       {isViewingOtherDay
                         ? fmt("↩ Tap to return to {day}", { day: dayDisplayName(sessionDay) })
                         : fmt("Session day: {day}", { day: dayDisplayName(sessionDay) })}
                    </p>
                 </div>
              </button>
              <Btn onClick={handleFinishClick} className="bg-red-500 hover:bg-red-600 text-white font-black px-6 shadow-xl shadow-red-500/20 flex-shrink-0">
                 {t("■ Finish Workout")}
              </Btn>
           </div>
        </div>,
        document.body
      )}

      {/* Automatic Workout Completion Celebration */}
      {completionSummary && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in" onClick={() => setCompletionSummary(null)}>
          <div className="w-full max-w-sm bg-zinc-900 border border-emerald-500/30 rounded-3xl p-6 shadow-2xl shadow-emerald-500/10 text-center" onClick={e => e.stopPropagation()}>
            <div className="w-20 h-20 mx-auto rounded-3xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-4">
              <span className="text-4xl">🏆</span>
            </div>
            <p className="text-[10px] font-black text-emerald-400 uppercase tracking-widest mb-2">{t("Workout Complete")}</p>
            <h3 className="text-2xl font-black text-white mb-2">{t("All required sets logged")}</h3>
            <p className="text-sm text-zinc-400 mb-5">
              {t("Finished in")} <span className="text-white font-black">{completionSummary.duration}</span>
            </p>

            <div className="bg-black/40 rounded-2xl border border-white/6 p-4 mb-4">
              <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest mb-1">
                {completionSummary.monthName} {t("Leaderboard Count")}
              </p>
              <div className="flex items-baseline justify-center gap-2">
                <span className="text-5xl font-black text-emerald-400" style={{ textShadow: '0 0 18px rgba(16,185,129,0.45)' }}>
                  {completionSummary.monthlyWorkouts ?? '—'}
                </span>
                <span className="text-xs font-black text-zinc-500 uppercase tracking-widest">{t("workouts")}</span>
              </div>
            </div>

            <p className="text-sm text-amber-300 font-bold leading-relaxed mb-6">
              “{t(completionSummary.motivation)}”
            </p>

            <Btn full onClick={() => setCompletionSummary(null)}>
              {t("Let's go")}
            </Btn>
          </div>
        </div>,
        document.body
      )}

      {/* Rest Timer — floating bar after the last set of an exercise */}
      {restTimer && restTimer.isLastSet && createPortal(
        <div
          className="fixed left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-2rem)] max-w-sm animate-slide-up-fade"
          style={{ bottom: activeSession ? '166px' : '112px' }}
        >
          <div className="relative overflow-hidden rounded-2xl border border-emerald-500/30 bg-zinc-900/95 shadow-2xl shadow-emerald-500/20 backdrop-blur-md">
            <RestProgressBar endsAt={restTimer.endsAt} totalSec={restTimer.total} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 p-3.5 sm:p-4">
              <RestCountdown
                key={restTimer.endsAt}
                endsAt={restTimer.endsAt}
                totalSec={restTimer.total}
                size={52}
                onDone={handleRestFinished}
              />
              <div className="flex-1 min-w-[120px]">
                {restDone ? (
                  <p className="text-lg font-black text-emerald-400 leading-tight">{t('GO! 🔥')}</p>
                ) : (
                  <>
                    <p className="text-white font-black text-sm leading-tight">{t('Rest up — set complete!')}</p>
                    <p className="text-emerald-400 text-xs font-semibold truncate leading-tight">
                      {restTimer.nextLabel ? `${t('Up next')}: ${restTimer.nextLabel}` : t('Workout complete!')}
                    </p>
                  </>
                )}
              </div>
              <div className="w-full sm:w-auto flex justify-end">
                <RestControls onExtend={extendRest} onSkip={clearRest} />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Video Modal */}
      {videoEx && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/90 backdrop-blur-md" onClick={() => setVideoEx(null)}>
          <div className="w-full max-w-2xl bg-black rounded-3xl border border-white/10 overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="p-5 flex items-start justify-between border-b border-white/10">
              <div>
                <h3 className="text-2xl font-black text-white">{videoEx.name}</h3>
                <p className="text-slate-400 text-sm mt-0.5">{videoEx.notes}</p>
              </div>
              <button onClick={() => setVideoEx(null)} className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-white transition text-lg">✕</button>
            </div>
            <div className="w-full bg-black aspect-video">
              {getEmbedUrl(videoEx.videoUrl) ? (
                <iframe src={getEmbedUrl(videoEx.videoUrl)} className="w-full h-full border-0" allowFullScreen allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-500 text-sm font-bold">{t("Video not available")}</div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
      
      {/* Incomplete Workout Confirmation Modal */}
      {showFinishConfirm && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in" onClick={() => setShowFinishConfirm(false)}>
          <div className="w-full max-w-sm bg-zinc-900 border border-white/10 rounded-3xl p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="text-center mb-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3">
                <span className="text-3xl">💪</span>
              </div>
              <h3 className="text-xl font-black text-white mb-1">{t("You're Almost There!")}</h3>
              <p className="text-sm text-zinc-400">{t("Don't give up now! You've come this far — finish strong!")}</p>
            </div>

            {/* Progress summary */}
            <div className="bg-black/40 rounded-2xl p-4 border border-white/5 mb-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-black text-zinc-500 uppercase tracking-widest">{t("Progress")}</span>
                <span className="text-sm font-black text-amber-400">{sessionDoneCount}/{sessionExercises.length} {t("exercises")}</span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/5 overflow-hidden mb-4">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${sessionExercises.length > 0 ? (sessionDoneCount / sessionExercises.length) * 100 : 0}%`,
                    background: sessionDoneCount === 0 ? '#ef4444' : sessionDoneCount < sessionExercises.length ? '#f59e0b' : '#10b981'
                  }}
                />
              </div>
              {/* Incomplete exercises list */}
              <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar">
                {sessionExercises.map(ex => {
                  const todayStr = getLocalDateStr()
                  const hist = exerciseHistory[ex.id]?.[todayStr]
                  const prescribedSets = parseInt(ex.sets) || 1
                  const completedSets = Array.isArray(hist) ? hist.filter(s => s && s.done).length : 0
                  const isComplete = completedSets >= prescribedSets
                  return (
                    <div key={ex.id} className={`flex items-center justify-between py-1.5 px-2 rounded-lg ${isComplete ? 'opacity-50' : 'bg-white/5'}`}>
                      <span className={`text-xs font-bold ${isComplete ? 'text-emerald-400 line-through' : 'text-white'}`}>{ex.name}</span>
                      <span className={`text-[10px] font-black ${isComplete ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {completedSets}/{prescribedSets} {t("sets")}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 12h lockout disclaimer */}
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-5 flex items-start gap-2">
              <span className="text-sm mt-0.5">⚠️</span>
              <p className="text-[11px] text-red-300 font-bold leading-relaxed">
                {t("If you end this session now, you won't be able to start a new one for the next 12 hours. Your coach will also be notified of any skipped exercises.")}
              </p>
            </div>

            {/* Action buttons */}
            <div className="flex gap-3">
              <button
                onClick={() => setShowFinishConfirm(false)}
                className="flex-1 py-3 rounded-xl text-sm font-black text-white hover:brightness-110 transition-all shadow-lg shadow-emerald-500/20"
                style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}
              >
                {t("💪 Keep Going!")}
              </button>
              <button
                onClick={() => doFinishSession(false)}
                className="flex-1 py-3 rounded-xl bg-zinc-800 border border-white/10 text-sm font-black text-zinc-400 hover:text-red-400 hover:border-red-500/30 transition-all"
              >
                {t("End Anyway")}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 12-Hour Cooldown Modal */}
      {showCooldownModal && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in" onClick={() => setShowCooldownModal(false)}>
          <div className="w-full max-w-sm bg-zinc-900 border border-white/10 rounded-3xl p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="text-center mb-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3">
                <span className="text-3xl">⏳</span>
              </div>
              <h3 className="text-xl font-black text-white mb-1">{t("Recovery Time")}</h3>
              <p className="text-sm text-zinc-400">{t("You can only start one session every 12 hours. Rest up and come back stronger!")}</p>
            </div>

            <div className="bg-black/40 rounded-2xl p-4 border border-white/5 mb-5 text-center">
              <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-2">{t("Next session available at")}</p>
              <p className="text-2xl font-black text-amber-400" style={{ fontFamily: "'Outfit', sans-serif" }}>
                {cooldownUntil ? cooldownUntil.toLocaleTimeString(dateLoc, { hour: '2-digit', minute: '2-digit' }) : '--:--'}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {cooldownUntil ? cooldownUntil.toLocaleDateString(dateLoc, { weekday: 'long', month: 'short', day: 'numeric' }) : ''}
              </p>
            </div>

            <button
              onClick={() => setShowCooldownModal(false)}
              className="w-full py-3 rounded-xl text-sm font-black text-white transition-all shadow-lg"
              style={{ background: 'linear-gradient(135deg, #F59E0B, #D97706)', boxShadow: '0 4px 20px rgba(245,158,11,0.3)' }}
            >
              {t("Got it 👍")}
            </button>
          </div>
        </div>,
        document.body
      )}
      {/* Completed Day Read-Only Log View */}
      {viewingCompletedDay && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in" onClick={() => setViewingCompletedDay(null)}>
          <div className="w-full max-w-md bg-zinc-900 border border-white/10 rounded-3xl p-6 shadow-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-start justify-between mb-5">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-2xl">{viewingCompletedDay.isIncomplete ? '⚠️' : '💪'}</span>
                  <h3 className={`text-xl font-black ${viewingCompletedDay.isIncomplete ? 'text-red-400' : 'text-emerald-400'}`}>
                    {viewingCompletedDay.isIncomplete ? t("Incomplete Workout") : t("Great work!")}
                  </h3>
                </div>
                <p className="text-base font-black text-white">{viewingCompletedDay.dayName}</p>
                {viewingCompletedDay.session && (
                  <div className="flex items-center gap-3 mt-2">
                    <span className="text-xs text-zinc-400">
                      {new Date(viewingCompletedDay.session.started_at).toLocaleDateString(dateLoc, { weekday: 'long', month: 'short', day: 'numeric' })}
                    </span>
                    {viewingCompletedDay.session.duration_seconds && (
                      <span className="text-xs font-bold text-amber-400">
                        ⏱ {Math.floor(viewingCompletedDay.session.duration_seconds / 60)}:{(viewingCompletedDay.session.duration_seconds % 60).toString().padStart(2, '0')}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button
                onClick={() => setViewingCompletedDay(null)}
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-white transition text-lg flex-shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Completion stats */}
            {viewingCompletedDay.session && (
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3 mb-4 flex items-center justify-between">
                <span className="text-xs font-black text-emerald-400 uppercase tracking-widest">{t("Completed")}</span>
                <span className="text-sm font-black text-white">
                  {viewingCompletedDay.session.exercises_done || 0}/{viewingCompletedDay.session.exercises_total || 0} {t("exercises")}
                </span>
              </div>
            )}

            {/* Exercise logs */}
            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3">
              {viewingCompletedDay.logs.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-zinc-500 font-bold">{t("No sets were logged for this session")}</p>
                </div>
              ) : (() => {
                // Group logs by exercise_id
                const grouped = {}
                viewingCompletedDay.logs.forEach(log => {
                  if (!grouped[log.exercise_id]) grouped[log.exercise_id] = []
                  grouped[log.exercise_id].push(log)
                })
                // Build exercise name map
                const nameMap = {}
                viewingCompletedDay.exercises.forEach(ex => {
                  if (ex.id && ex.name) nameMap[ex.id] = ex.name
                })
                return Object.entries(grouped).map(([exId, logs], idx) => (
                  <div key={exId} className="bg-black/30 rounded-2xl p-4 border border-white/5">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black bg-emerald-500/15 text-emerald-400">
                          {idx + 1}
                        </div>
                        <h4 className="text-sm font-black text-white">{nameMap[exId] || exId}</h4>
                      </div>
                      <span className="text-[10px] font-bold text-zinc-500 bg-white/5 px-2 py-0.5 rounded-lg">
                        {logs.length} {t("sets")}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {logs.map((log, sIdx) => (
                        <div key={log.id || sIdx} className="bg-white/5 rounded-xl px-3 py-2 border border-white/5">
                          <div className="text-[10px] font-black text-zinc-500 mb-0.5">{fmt('Set {n}', { n: sIdx + 1 })}</div>
                          <div className="text-sm font-black text-white">
                            {log.weight}<span className="text-zinc-500 text-xs">{log.unit || 'kg'}</span>
                            <span className="text-zinc-400 font-medium"> × {log.reps}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              })()}
            </div>

            {/* Resume Button */}
            {viewingCompletedDay.isIncomplete && (
              <div className="mt-4 border-t border-white/10 pt-4">
                <button
                  onClick={() => handleResumeSession(viewingCompletedDay.session)}
                  className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest text-sm py-3 rounded-xl transition-all shadow-lg shadow-amber-500/20 active:scale-95 flex items-center justify-center gap-2"
                >
                  <span>🔄</span> {t("Resume Workout")}
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Progression chart */}
      <ProgressionChartModal open={!!chartEx} onClose={() => setChartEx(null)} exerciseName={chartEx?.name} history={chartEx ? exerciseHistory[chartEx.id] : null} />
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// CLIENT — Daily Check-in
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// CHECK-IN HISTORY — past daily check-in answers & streaks
// ═══════════════════════════════════════════════════════════════
const TONE_COLORS = { green: '#10B981', amber: '#F59E0B', red: '#EF4444', slate: '#71717A' }

function CheckinHistoryCard({ user }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    let mounted = true
    ;(async () => {
      try {
        const { data } = await supabase
          .from('daily_checkins')
          .select('*')
          .eq('client_id', user.id)
          .order('checkin_date', { ascending: false })
          .limit(90)
        if (mounted) setRows(data || [])
      } catch (err) {
        console.error('Failed to load check-in history:', err)
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [user?.id])

  if (loading) return <SkeletonCard lines={3} />
  if (rows.length === 0) return null

  // Streak: consecutive check-in days ending today (or yesterday if today is not done yet)
  const streak = (() => {
    const dates = new Set(rows.map(r => r.checkin_date))
    const cursor = new Date()
    if (!dates.has(getLocalDateString(cursor))) cursor.setDate(cursor.getDate() - 1)
    let count = 0
    while (dates.has(getLocalDateString(cursor))) {
      count += 1
      cursor.setDate(cursor.getDate() - 1)
    }
    return count
  })()

  const monthStart = getLocalDateString(new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const monthCount = rows.filter(r => r.checkin_date >= monthStart).length

  const visible = expanded ? rows : rows.slice(0, 7)

  return (
    <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl font-black text-white">🗓️ {t("Check-in History")}</h3>
        <div className="flex gap-2">
          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-amber-500/10 text-amber-400 border border-amber-500/20">
            🔥 {streak} {t("day streak")}
          </span>
          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-white/5 text-zinc-300 border border-white/10">
            {monthCount} {t("this month")}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {visible.map(row => (
          <details key={row.checkin_date} className="bg-white/3 border border-white/6 rounded-xl overflow-hidden group">
            <summary className="flex items-center gap-2 px-3 py-2.5 cursor-pointer select-none">
              <span className="text-xs font-bold text-white">{formatCheckinDate(row.checkin_date)}</span>
              <span className="ml-auto flex items-center gap-1.5">
                {DAILY_CHECKIN_QUESTIONS.map(q => (
                  <span
                    key={q.key}
                    title={t(q.question)}
                    className="w-2 h-2 rounded-full"
                    style={{ background: TONE_COLORS[getCheckinAnswerTone(q.key, row[q.key])] || TONE_COLORS.slate }}
                  />
                ))}
                <span className="text-zinc-600 text-xs transition group-open:rotate-180">▾</span>
              </span>
            </summary>
            <div className="px-3 pb-3 space-y-1.5 border-t border-white/5 pt-2.5">
              {DAILY_CHECKIN_QUESTIONS.map(q => {
                const opt = getCheckinOption(q.key, row[q.key])
                return (
                  <div key={q.key} className="flex justify-between gap-3">
                    <span className="text-[11px] text-zinc-500 font-bold">{t(q.question)}</span>
                    <span
                      className="text-[11px] font-black text-right"
                      style={{ color: TONE_COLORS[getCheckinAnswerTone(q.key, row[q.key])] || '#FAFAFA' }}
                    >
                      {opt?.label ? t(opt.label) : '—'}
                    </span>
                  </div>
                )
              })}
              {row.notes && (
                <p className="text-[11px] text-zinc-400 italic pt-1.5 border-t border-white/5">“{row.notes}”</p>
              )}
            </div>
          </details>
        ))}
      </div>

      {rows.length > 7 && (
        <button
          onClick={() => setExpanded(e => !e)}
          className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-bold transition"
        >
          {expanded ? t("Show less") : `${t("Show all")} (${rows.length})`}
        </button>
      )}
    </div>
  )
}

function DailyCheckinSection({ user }) {
  const { t } = useTranslation()
  const checkinDate = getYesterdayLocalDateString()
  const emptyForm = useMemo(() => ({
    day_rating: '',
    nutrition_adherence: '',
    training_adherence: '',
    recovery: '',
    obstacle: '',
    notes: '',
  }), [])

  const [form, setForm] = useState(emptyForm)
  const [savedCheckin, setSavedCheckin] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const savingRef = useRef(false)

  useEffect(() => {
    let active = true
    if (!user?.id) {
      setLoading(false)
      return
    }

    setLoading(true)
    setLoadError(null)

    const loadCheckin = async () => {
      try {
        const { data, error } = await supabase
          .from('daily_checkins')
          .select('*')
          .eq('client_id', user.id)
          .eq('checkin_date', checkinDate)
          .maybeSingle()

        if (error) throw error
        if (!active) return

        if (data) {
          setSavedCheckin(data)
          setForm({
            day_rating: data.day_rating || '',
            nutrition_adherence: data.nutrition_adherence || '',
            training_adherence: data.training_adherence || '',
            recovery: data.recovery || '',
            obstacle: data.obstacle || '',
            notes: data.notes || '',
          })
          setNotesOpen(!!data.notes)
        } else {
          setSavedCheckin(null)
          setForm(emptyForm)
          setNotesOpen(false)
        }
        setDirty(false)
      } catch (error) {
        if (active) setLoadError(error.message || 'Failed to load check-in')
      } finally {
        if (active) setLoading(false)
      }
    }

    loadCheckin()
    return () => { active = false }
  }, [user?.id, checkinDate, emptyForm, reloadTick])

  const answered = DAILY_CHECKIN_QUESTIONS.filter(question => !!form[question.key]).length
  const allAnswered = answered === DAILY_CHECKIN_QUESTIONS.length
  const notesLength = form.notes.length

  function updateAnswer(key, value) {
    if (form[key] === value) return
    setForm(prev => ({ ...prev, [key]: value }))
    setSaveError(null)
    setSaveSuccess(false)
    if (savedCheckin) setDirty(true)
  }

  function updateNotes(value) {
    setForm(prev => ({ ...prev, notes: value }))
    setSaveError(null)
    setSaveSuccess(false)
    if (savedCheckin) setDirty(true)
  }

  async function submitCheckin() {
    if (savingRef.current || !user?.id) return

    if (!allAnswered) {
      setSaveError(t('Please answer all five questions.'))
      return
    }

    if (notesLength > DAILY_CHECKIN_NOTES_MAX) {
      setSaveError(t('Your note is too long. Please keep it under 500 characters.'))
      return
    }

    savingRef.current = true
    setSaving(true)
    setSaveError(null)
    setSaveSuccess(false)

    try {
      const { data, error } = await supabase
        .from('daily_checkins')
        .upsert({
          client_id: user.id,
          checkin_date: checkinDate,
          day_rating: form.day_rating,
          nutrition_adherence: form.nutrition_adherence,
          training_adherence: form.training_adherence,
          recovery: form.recovery,
          obstacle: form.obstacle,
          notes: form.notes.trim() || null,
        }, { onConflict: 'client_id, checkin_date' })
        .select('*')
        .single()

      if (error) throw error
      setSavedCheckin(data)
      setForm(prev => ({ ...prev, notes: data?.notes || '' }))
      setDirty(false)
      setSaveSuccess(true)
    } catch (error) {
      console.error('Error saving daily check-in', error)
      setSaveError(error.message || t('Failed to save check-in'))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <div id="daily-checkin" className="glass-panel rounded-3xl p-5 relative overflow-hidden scroll-mt-24">
      <div className="flex items-start justify-between gap-3 mb-4 relative z-10">
        <div className="min-w-0">
          <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">
            {t('Yesterday')}
          </p>
          <h3 className="text-xl font-black text-white">{t('Daily Check-in')}</h3>
          <p className="text-[11px] text-zinc-500 mt-1">
            {formatCheckinDate(checkinDate)} · {t('Takes under a minute')}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          {savedCheckin ? (
            dirty ? (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black"
                style={{ background: S.amberBg, color: S.amber, border: `1px solid ${S.amberBdr}` }}
              >
                ● {t('Unsaved changes')}
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black"
                style={{ background: S.greenBg, color: S.green, border: `1px solid ${S.greenBdr}` }}
              >
                ✓ {t('Saved')}
              </span>
            )
          ) : (
            <span className="text-[10px] font-bold text-zinc-500">
              {answered}/5 {t('answered')}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-10 text-center relative z-10">
          <span className="inline-block w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <p className="mt-2 text-xs font-bold text-zinc-500">{t("Loading yesterday's check-in...")}</p>
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-3 relative z-10">
          <p className="text-xs font-bold text-red-400">{loadError}</p>
          <button
            type="button"
            onClick={() => setReloadTick(value => value + 1)}
            className="mt-2 text-[11px] font-black text-amber-400 hover:text-amber-300 transition"
          >
            {t('Try again')}
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-3.5 relative z-10">
            {DAILY_CHECKIN_QUESTIONS.map((question, questionIndex) => (
              <div key={question.key}>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <p className="text-xs font-bold text-zinc-300">
                    {questionIndex + 1}. {t(question.question)}
                  </p>
                  {form[question.key] && (
                    <span className="text-[10px] font-black" style={{ color: S.green }}>✓</span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {question.options.map(option => {
                    const isActive = form[question.key] === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => updateAnswer(question.key, option.value)}
                        disabled={saving}
                        aria-pressed={isActive}
                        className={`min-h-[46px] rounded-xl border px-1.5 py-2 text-[10px] sm:text-xs font-black leading-tight transition-all active:scale-95 disabled:cursor-wait ${isActive ? 'text-zinc-950' : 'text-zinc-400 hover:text-white'}`}
                        style={isActive
                          ? { background: S.amber, borderColor: S.amber, boxShadow: S.amberGlow }
                          : { background: 'rgba(255,255,255,0.03)', borderColor: 'rgba(255,255,255,0.08)' }}
                      >
                        {t(option.label)}
                      </button>
                    )
                  })}
                </div>
                {question.key === 'training_adherence' && (
                  <p className="mt-1.5 text-[10px] leading-snug text-zinc-500">
                    {t('A planned rest day counts as following your plan.')}
                  </p>
                )}
              </div>
            ))}

            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setNotesOpen(open => !open)
                  setSaveError(null)
                }}
                className="text-[11px] font-black text-amber-400 hover:text-amber-300 transition"
              >
                {notesOpen ? `− ${t('Hide note')}` : `+ ${t('Add a note (optional)')}`}
              </button>
              {notesOpen && (
                <div className="mt-2">
                  <textarea
                    value={form.notes}
                    onChange={event => updateNotes(event.target.value)}
                    maxLength={DAILY_CHECKIN_NOTES_MAX}
                    rows={3}
                    disabled={saving}
                    placeholder={t('Anything that needs more explanation?')}
                    className="w-full px-3.5 py-3 rounded-xl border border-white/10 text-sm focus:outline-none focus:border-amber-400 font-semibold bg-white/5 text-white placeholder-zinc-600 transition-colors resize-none disabled:opacity-60"
                  />
                  <div className="mt-1 flex items-center justify-between">
                    <p className="text-[10px] text-zinc-500">{t('Optional')}</p>
                    <p
                      className="text-[10px] font-bold"
                      style={{ color: notesLength > DAILY_CHECKIN_NOTES_MAX - 50 ? S.amber : S.muted }}
                    >
                      {notesLength}/{DAILY_CHECKIN_NOTES_MAX}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {saveError && (
            <div className="mt-3 flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-bold relative z-10">
              <span>⚠</span>
              <span>{saveError}</span>
            </div>
          )}
          {saveSuccess && (
            <div className="mt-3 flex items-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs font-bold relative z-10">
              <span>✓</span>
              <span>{t('Check-in saved for yesterday.')}</span>
            </div>
          )}

          <button
            type="button"
            onClick={submitCheckin}
            disabled={saving || !allAnswered}
            className="mt-3 w-full py-3 rounded-xl font-black text-zinc-950 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed relative z-10"
            style={{ background: S.amber, boxShadow: '0 4px 20px rgba(245,158,11,0.2)' }}
          >
            {saving ? t('Saving...') : savedCheckin ? t('Update check-in') : t('Save check-in')}
          </button>

          {!allAnswered && (
            <p className="mt-2 text-[10px] text-zinc-500 relative z-10">
              {t('Answer all five questions to save your check-in.')}
            </p>
          )}
          {savedCheckin?.submitted_at && !saveSuccess && (
            <p className="mt-2 text-[10px] text-zinc-500 relative z-10">
              {t('Last saved')} {new Date(savedCheckin.submitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// CLIENT — Phone reminders
// ═══════════════════════════════════════════════════════════════
function PushRemindersCard({ user }) {
  const { t, lang } = useTranslation()
  const [state, setState] = useState('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true

    async function loadState() {
      const support = getPushSupport()
      if (!active) return

      if (support === 'native' || support === 'unsupported') {
        setState(support)
        return
      }
      if (support === 'ios-install') {
        setState('ios-install')
        return
      }
      if (Notification.permission === 'denied') {
        setState('denied')
        return
      }
      if (Notification.permission === 'granted') {
        const linked = await claimExistingPushSubscription(user?.id, lang)
        if (!active) return
        setState(linked ? 'granted' : 'default')
        return
      }
      setState('default')
    }

    loadState().catch(loadError => {
      console.warn('Unable to load push notification state', loadError)
      if (active) setState('default')
    })

    return () => { active = false }
  }, [user?.id, lang])

  async function handleEnable() {
    if (!user?.id) return
    setBusy(true)
    setError(null)
    try {
      const result = await enablePushNotifications(user.id, lang)
      if (result.permission === 'denied') {
        setState('denied')
      } else if (result.ok) {
        setState('granted')
      } else {
        setState('default')
      }
    } catch (enableError) {
      setError(enableError.message || t('Could not enable notifications.'))
    } finally {
      setBusy(false)
    }
  }

  async function handleDisable() {
    if (!user?.id) return
    setBusy(true)
    setError(null)
    try {
      await disablePushNotifications(user.id)
      setState('default')
    } catch (disableError) {
      setError(disableError.message || t('Could not update notifications.'))
    } finally {
      setBusy(false)
    }
  }

  if (state === 'native' || state === 'unsupported') return null

  const isOn = state === 'granted'
  const isDenied = state === 'denied'
  const isIosInstall = state === 'ios-install'
  const isLoading = state === 'loading'

  const description = isOn
    ? t('Reminders are on for this device.')
    : isDenied
      ? t('Notifications are blocked. Enable them in your browser settings.')
      : isIosInstall
        ? t('Add AT Fitness to your Home Screen to enable notifications.')
        : t('Get a reminder to complete your daily check-in.')

  return (
    <div className="glass-panel rounded-3xl p-4 relative overflow-hidden">
      <div className="flex items-center gap-3 relative z-10">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{
            background: isOn ? S.greenBg : S.amberBg,
            border: `1px solid ${isOn ? S.greenBdr : S.amberBdr}`,
          }}
        >
          <span className="text-lg">{isOn ? '🔔' : '🔕'}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-black text-white">{t('Phone reminders')}</p>
          <p className="text-[11px] text-zinc-500 leading-snug">{description}</p>
        </div>
        {isLoading ? (
          <span className="w-4 h-4 border-2 border-amber-500 border-t-transparent rounded-full animate-spin flex-shrink-0" />
        ) : state === 'default' ? (
          <button
            type="button"
            onClick={handleEnable}
            disabled={busy}
            className="px-3 py-2 rounded-xl text-[11px] font-black transition-all active:scale-95 disabled:opacity-50 flex-shrink-0"
            style={{ background: S.amber, color: S.dark }}
          >
            {busy ? '...' : t('Enable')}
          </button>
        ) : isOn ? (
          <button
            type="button"
            onClick={handleDisable}
            disabled={busy}
            className="px-3 py-2 rounded-xl text-[11px] font-black border border-white/10 text-zinc-300 hover:text-white hover:border-white/20 transition-all active:scale-95 disabled:opacity-50 flex-shrink-0"
          >
            {busy ? '...' : t('Turn off')}
          </button>
        ) : null}
      </div>
      {isIosInstall && (
        <p className="mt-2 text-[10px] leading-snug text-amber-400/80 relative z-10">
          {t('Tap Share, then Add to Home Screen. Open the installed app and enable reminders.')}
        </p>
      )}
      {isDenied && (
        <p className="mt-2 text-[10px] leading-snug text-zinc-500 relative z-10">
          {t('In Chrome: open the site settings from the address bar and allow notifications. On iPhone: Settings > Notifications > AT Fitness.')}
        </p>
      )}
      {error && (
        <p className="mt-2 text-[10px] text-red-400 relative z-10">{error}</p>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// CLIENT — Daily Checklist
// ═══════════════════════════════════════════════════════════════
export function ChecklistView({ user }) {
  const { t } = useTranslation();

  const STEP_GOAL = 8000
  const STEP_RANGES = [
    { label: t('7 Days'), days: 7 },
    { label: t('30 Days'), days: 30 },
    { label: t('90 Days'), days: 90 },
  ]

  const [stepRange, setStepRange] = useState(7)
  const [stepLogs, setStepLogs] = useState([])
  const [todaySteps, setTodaySteps] = useState('')
  const [isSavingSteps, setIsSavingSteps] = useState(false)
  const [stepsError, setStepsError] = useState(null)

  const todayStr = new Date().toISOString().split('T')[0]

  const fetchStepLogs = useCallback(async (rangeDays) => {
    if (!user) return
    try {
      const start = new Date()
      start.setUTCDate(start.getUTCDate() - (rangeDays - 1))
      const startISO = start.toISOString().split('T')[0]
      const { data, error } = await supabase
        .from('step_logs')
        .select('log_date, step_count, goal_target, is_goal_met')
        .eq('user_id', user.id)
        .gte('log_date', startISO)
        .order('log_date', { ascending: true })
      if (error) throw error
      const logs = data || []
      setStepLogs(logs)
      const row = logs.find(l => l.log_date === todayStr)
      setTodaySteps(row ? String(row.step_count) : '')
    } catch (e) {
      console.error('Error fetching steps', e)
      setStepsError(e.message || 'Failed to load steps')
    }
  }, [user, todayStr])

  useEffect(() => {
    fetchStepLogs(stepRange)
  }, [stepRange, fetchStepLogs])

  // Build the chart dataset for the selected range (fills gaps with 0s)
  const stepChartData = useMemo(() => {
    const byDate = {}
    stepLogs.forEach(l => { byDate[l.log_date] = l })
    const arr = []
    const start = new Date()
    start.setUTCDate(start.getUTCDate() - (stepRange - 1))
    for (let i = 0; i < stepRange; i++) {
      const d = new Date(start)
      d.setUTCDate(d.getUTCDate() + i)
      const iso = d.toISOString().split('T')[0]
      const row = byDate[iso]
      arr.push({
        date: iso,
        label: iso.substring(5).replace('-', '/'),
        steps: row ? row.step_count : 0,
        goal: row?.goal_target || STEP_GOAL,
        met: row ? !!row.is_goal_met : false,
        logged: !!row,
      })
    }
    return arr
  }, [stepLogs, stepRange])

  const stepGoal = stepLogs.find(l => l.goal_target)?.goal_target || STEP_GOAL

  // Analytics over the logged days within the selected range
  const stepMetrics = useMemo(() => {
    const logged = stepChartData.filter(d => d.logged)
    const count = logged.length
    const avg = count ? Math.round(logged.reduce((s, d) => s + d.steps, 0) / count) : 0
    const metCount = logged.filter(d => d.met).length
    const completionRate = count ? Math.round((metCount / count) * 100) : 0
    let streak = 0
    const metByDate = {}
    stepChartData.forEach(d => { metByDate[d.date] = d.met })
    const cur = new Date()
    cur.setUTCDate(cur.getUTCDate())
    if (!metByDate[todayStr]) cur.setUTCDate(cur.getUTCDate() - 1)
    while (metByDate[cur.toISOString().split('T')[0]] === true) {
      streak++
      cur.setUTCDate(cur.getUTCDate() - 1)
    }
    return { avg, completionRate, streak }
  }, [stepChartData, todayStr])

  const todayStepsNum = parseInt(todaySteps, 10) || 0

  // Upsert today's steps (ON CONFLICT user_id, log_date) with optimistic UI
  const saveTodaySteps = async () => {
    if (!user) return
    const value = parseInt(todaySteps, 10)
    if (isNaN(value) || value < 0) return
    setIsSavingSteps(true)
    setStepsError(null)
    const prevLogs = stepLogs
    const optimisticRow = { log_date: todayStr, step_count: value, goal_target: stepGoal, is_goal_met: value >= stepGoal }
    setStepLogs(prev => {
      const rest = prev.filter(l => l.log_date !== todayStr)
      return [...rest, optimisticRow].sort((a, b) => a.log_date.localeCompare(b.log_date))
    })
    try {
      const { data, error } = await supabase
        .from('step_logs')
        .upsert({
          user_id: user.id,
          log_date: todayStr,
          step_count: value,
          goal_target: stepGoal,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id, log_date' })
        .select('log_date, step_count, goal_target, is_goal_met')
        .single()
      if (error) throw error
      if (data) {
        setStepLogs(prev => {
          const rest = prev.filter(l => l.log_date !== data.log_date)
          return [...rest, data].sort((a, b) => a.log_date.localeCompare(b.log_date))
        })
      }
    } catch (e) {
      console.error('Error saving steps', e)
      setStepsError(e.message || 'Failed to save steps')
      setStepLogs(prevLogs)
    }
    setIsSavingSteps(false)
  }

  const renderStepTooltip = ({ active, payload }) => {
    if (!active || !payload || !payload.length) return null
    const d = payload[0].payload
    return (
      <div className="rounded-xl px-3 py-2 text-xs font-bold" style={{ background: '#18181B', border: '1px solid rgba(255,255,255,0.1)' }}>
        <p className="text-zinc-400">{d.date}</p>
        <p className="text-white">{d.steps >= 1000 ? `${(d.steps / 1000).toFixed(1)}k` : d.steps} {t('steps')}</p>
        <p style={{ color: d.met ? S.green : d.logged ? '#F59E0B' : '#71717A' }}>
          {d.logged ? (d.met ? `✓ ${t('Goal met')}` : t('Goal not met')) : t('No log')}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <DailyCheckinSection user={user} />
      <CheckinHistoryCard user={user} />
      <PushRemindersCard user={user} />

      {/* Steps with Chart */}
      <div className="glass-panel rounded-3xl p-5 relative overflow-hidden">
        <div className="flex items-center justify-between mb-4 relative z-10">
          <div>
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">
              {t("Movement")}
            </p>
            <h3 className="text-xl font-black text-white">{t("Step Tracker")}</h3>
          </div>
          <div className="text-right">
            <span
              className="text-3xl font-black neon-text-cyan"
              style={{ color: todayStepsNum >= stepGoal ? S.green : '#22D3EE' }}
            >
              {todayStepsNum >= 1000 ? `${(todayStepsNum / 1000).toFixed(1)}k` : todayStepsNum}
            </span>
          </div>
        </div>

        {/* Range Selector */}
        <div className="flex items-center gap-2 mb-4 relative z-10">
          {STEP_RANGES.map(r => (
            <button
              key={r.days}
              onClick={() => setStepRange(r.days)}
              className="px-3 py-1.5 rounded-lg text-xs font-black transition-all"
              style={stepRange === r.days
                ? { background: 'rgba(34,211,238,0.15)', color: '#22D3EE', border: '1px solid rgba(34,211,238,0.35)' }
                : { background: 'rgba(255,255,255,0.04)', color: '#71717A', border: '1px solid rgba(255,255,255,0.08)' }}
            >
              {r.label}
            </button>
          ))}
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-3 gap-2 mb-4 relative z-10">
          <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
            <p className="text-lg font-black text-white">{stepMetrics.avg >= 1000 ? `${(stepMetrics.avg / 1000).toFixed(1)}k` : stepMetrics.avg}</p>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{t('Daily Average')}</p>
          </div>
          <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
            <p className="text-lg font-black" style={{ color: S.green }}>{stepMetrics.completionRate}%</p>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{t('Goal Completion Rate')}</p>
          </div>
          <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
            <p className="text-lg font-black" style={{ color: S.amber }}>{stepMetrics.streak} <span className="text-xs text-zinc-500 font-bold">{t('days')}</span></p>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{t('Current Streak')}</p>
          </div>
        </div>

        {/* Steps Chart */}
        <div className="w-full h-[220px] mb-4 relative z-10">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stepChartData} margin={{ top: 6, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#71717A', fontSize: 10, fontWeight: 700 }}
                axisLine={false}
                tickLine={false}
                interval={stepRange > 30 ? 'preserveStartEnd' : 0}
              />
              <YAxis
                tick={{ fill: '#71717A', fontSize: 10, fontWeight: 700 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
              />
              <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={renderStepTooltip} />
              <ReferenceLine
                y={stepGoal}
                stroke={S.amber}
                strokeDasharray="6 4"
                label={{ value: t('Goal'), fill: S.amber, fontSize: 10, fontWeight: 900, position: 'insideTopRight' }}
              />
              <Bar dataKey="steps" radius={[4, 4, 0, 0]} maxBarSize={26}>
                {stepChartData.map((d, i) => (
                  <Cell key={i} fill={d.met ? '#10B981' : d.logged ? '#22D3EE' : 'rgba(255,255,255,0.06)'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {stepsError && (
          <p className="mb-3 text-xs font-bold text-red-400 relative z-10">{stepsError}</p>
        )}

        <div className="flex items-center gap-3 relative z-10">
          <input
            type="number"
            min={0}
            max={50000}
            step={100}
            value={todaySteps || ''}
            onChange={e => setTodaySteps(e.target.value)}
            placeholder={t("Today's steps...")}
            className="flex-1 px-4 py-3 rounded-xl border border-white/6 text-sm focus:outline-none focus:border-cyan-400 font-bold bg-white/3 text-white transition-colors"
          />
          <button 
            onClick={saveTodaySteps} 
            disabled={isSavingSteps}
            className="px-6 py-3 rounded-xl font-black text-zinc-900 transition-all hover:scale-105 active:scale-95 disabled:opacity-50"
            style={{ background: S.amber }}
          >
            {isSavingSteps ? '...' : t('Save')}
          </button>
        </div>
        
        {todayStepsNum >= stepGoal && (
          <p className="mt-3 text-xs font-bold text-cyan-400 relative z-10 drop-shadow-[0_0_8px_rgba(34,211,238,0.4)]">
            {t("✓ Awesome job hitting your step goal today!")}
          </p>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ROOT APP
// ═══════════════════════════════════════════════════════════════
export default function App() {
  const { t } = useTranslation();
  // Inject Outfit font
  useEffect(() => {
    if (!document.getElementById('outfit-font')) {
      const link = document.createElement("link")
      link.id = 'outfit-font'
      link.rel = 'stylesheet'
      link.href =
        'https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800;900&display=swap'
      document.head.appendChild(link)
    }
  }, [])

  const [user, setUser] = useState(null)
  const [authView, setAuthView] = useState('login')
  const [recoveryMode, setRecoveryMode] = useState(false)
  const [users, setUsers] = useState([])
  const [plans, setPlans] = useState([])
  const [showSplash, setShowSplash] = useState(false)
  const [splashDone, setSplashDone] = useState(false)
  const [isInitializing, setIsInitializing] = useState(true)
  const [dataLoading, setDataLoading] = useState(true)

  // Handle session persistence
  useEffect(() => {
    const fetchProfile = async (sessionUser) => {
      try {
        const lastSignInAt = await syncLastSignInAt(sessionUser)
        const { data, error } = await supabase.from('users').select("*").eq('id', sessionUser.id).single()
        if (data && !error) {
          setUser({ ...data, last_sign_in_at: lastSignInAt || data.last_sign_in_at })
          // Don't show splash on session restore — go straight to portal
          setSplashDone(true)
        }
      } catch (e) {
        console.error('Error fetching persistent profile:', e)
      } finally {
        setIsInitializing(false)
      }
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        fetchProfile(session.user)
      } else {
        setIsInitializing(false)
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (_event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true)
      }
      if (session?.user) {
        fetchProfile(session.user)
      } else {
        setUser(null)
        setUsers([])
        setPlans([])
        setIsInitializing(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Fetch admin/client global arrays only after authenticated
  useEffect(() => {
    if (!user?.id) return
    const fetchData = async () => {
      setDataLoading(true)
      try {
        const [
          { data: userList, error: uErr },
          { data: planList, error: pErr },
          { data: systemRows, error: sErr },
        ] = await Promise.all([
          supabase.from('users').select("*"),
          supabase.from('plans').select("*"),
          supabase.from('system').select("id, data").in('id', ['diet_library', 'training_library']),
        ])
        
        if (uErr) throw uErr
        if (pErr) throw pErr
        if (sErr) throw sErr

        setUsers(userList || [])
        const hydrated = await hydratePlans(planList || [])
        setPlans(mergeSystemTemplatePlan(hydrated, systemRows))
      } catch (err) {
        console.error('Error fetching data: ', err)
      } finally {
        setDataLoading(false)
      }
    }
    fetchData()

    const usersChannel = supabase
      .channel('public_users_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, payload => {
        if (payload.eventType === 'INSERT') {
          setUsers(prev => prev.some(u => u.id === payload.new.id) ? prev : [...prev, payload.new])
        } else if (payload.eventType === 'UPDATE') {
          setUsers(prev => prev.map(u => u.id === payload.new.id ? payload.new : u))
          setUser(prev => prev?.id === payload.new.id ? payload.new : prev)
        } else if (payload.eventType === 'DELETE') {
          setUsers(prev => prev.filter(u => u.id !== payload.old.id))
        }
      })
      .subscribe()

    return () => {
      supabase.removeChannel(usersChannel)
    }
  }, [user?.id])

  useEffect(() => {
    if (!user) return

    const templateLibraryChannel = supabase
      .channel('system_template_library')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system' },
        payload => {
          const nextRow = payload.new
          if (!nextRow || !['diet_library', 'training_library'].includes(nextRow.id)) return

          setPlans(prevPlans => {
            const currentTemplatePlan = prevPlans.find(plan => plan.id === SYSTEM_TEMPLATE_PLAN_ID) || {
              id: SYSTEM_TEMPLATE_PLAN_ID,
              diet: [],
              training: [],
            }

            const systemRows = [
              { id: 'diet_library', data: { diet: currentTemplatePlan.diet } },
              { id: 'training_library', data: { training: currentTemplatePlan.training } },
            ].map(row => (row.id === nextRow.id ? { id: nextRow.id, data: nextRow.data || {} } : row))

            return mergeSystemTemplatePlan(prevPlans, systemRows)
          })
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(templateLibraryChannel)
    }
  }, [user])

  // Update a user in Supabase and local state
  async function updateUser(userId, data) {
    try {
      const { error } = await supabase.from('users').update(data).eq('id', userId)
      if (error) throw error
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, ...data } : u))
    } catch (err) {
      console.error('Error updating user:', err)
      alert("Failed to update user.")
    }
  }

  // Permanently delete a user account (and all of its data) from the system.
  // Runs as a SECURITY DEFINER RPC so the client never needs the service key.
  async function deleteUser(userId) {
    try {
      const { error } = await supabase.rpc('delete_user_account', { p_user_id: userId })
      if (error) throw error
      setUsers(prev => prev.filter(u => u.id !== userId))
      setPlans(prev => prev.filter(p => p.id !== userId))
      return true
    } catch (err) {
      console.error('Error deleting user:', err)
      alert(t("Failed to delete account. Please try again."))
      return false
    }
  }

  function handleLogin(u) {
    setUser(u)
    setShowSplash(true)
    setSplashDone(false)
  }

  function handleSignup(newUser) {
    setUser(newUser)
    setShowSplash(true)
    setSplashDone(false)
  }

  function handleLogout() {
    supabase.auth.signOut()
  }

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center">
        <span className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#09090B] selection:bg-amber-500/30">
      <div className="h-full w-full relative">
        {showSplash && !splashDone ? (
          <div
            key="splash"
            className="absolute inset-0 z-50"
          >
            <ATSplash 
              userName={user?.name} 
              role={user?.role} 
              onComplete={() => { 
                setShowSplash(false); 
                setSplashDone(true) 
              }} 
            />
          </div>
        ) : recoveryMode ? (
          <div key="recovery" className="animate-fade-in">
            <SetPasswordScreen onDone={() => setRecoveryMode(false)} />
          </div>
        ) : !user ? (
          <div
            key="auth"
            className="animate-fade-in"
          >
            {authView === 'login' ? (
              <LoginPage
                users={users}
                onLogin={handleLogin}
                onNavigateSignup={() => setAuthView('signup')}
              />
            ) : (
              <SignupPage
                onNavigateLogin={() => setAuthView('login')}
                onSignup={handleSignup}
              />
            )}
          </div>
        ) : (
          <div
            key="portal"
            className="animate-fade-in"
            style={{ animationDuration: '1s' }}
          >
            <Suspense
              fallback={
                <div className="min-h-screen flex items-center justify-center">
                  <span className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
                </div>
              }
            >
              {user.role === 'admin' ? (
                <AdminDashboard
                  user={user}
                  users={users}
                  plans={plans}
                  setPlans={setPlans}
                  onUpdateUser={updateUser}
                  onDeleteUser={deleteUser}
                  onLogout={handleLogout}
                />
              ) : (
                <ClientPortal user={user} plans={plans} plansLoading={dataLoading} onLogout={handleLogout} />
              )}
            </Suspense>
          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PASSWORD RECOVERY — choose a new password after the email link
// ═══════════════════════════════════════════════════════════════
function SetPasswordScreen({ onDone }) {
  const { t } = useTranslation()
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  async function save() {
    if (!pw || !confirm) { setErr(t('Please fill in both fields.')); return }
    if (pw !== confirm) { setErr(t('Passwords do not match.')); return }
    if (pw.length < 6) { setErr(t('Password must be at least 6 characters.')); return }
    setSaving(true)
    setErr('')
    try {
      const { error } = await supabase.auth.updateUser({ password: pw })
      if (error) throw error
      setDone(true)
    } catch (e) {
      console.error('Password update error:', e)
      setErr(t('Could not update the password. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center p-5"
      style={{ background: S.bg, fontFamily: "'Outfit',sans-serif" }}
    >
      <div className="w-full max-w-md">
        <div className="bg-zinc-900 rounded-3xl p-8" style={{ border: '1px solid rgba(255,255,255,0.06)' }}>
          {done ? (
            <>
              <h2 className="text-2xl font-black text-white mb-2">{t('Password updated!')}</h2>
              <p className="text-zinc-500 text-sm mb-6">{t('You can now sign in with your new password.')}</p>
              <Btn full size="lg" onClick={onDone}>{t('Continue →')}</Btn>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-black text-white mb-1">{t('Choose a new password')}</h2>
              <p className="text-zinc-500 text-sm mb-7">{t('Set a new password for your account')}</p>
              <div className="space-y-4">
                <Field label={t('New Password')} type="password" value={pw} onChange={setPw} placeholder="••••••••" />
                <Field label={t('Confirm Password')} type="password" value={confirm} onChange={setConfirm} placeholder="••••••••" />
              </div>
              {err && (
                <div className="mt-4 flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-semibold">
                  <span>⚠</span> {err}
                </div>
              )}
              <Btn full size="lg" onClick={save} disabled={saving} className="mt-6">
                {saving ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    {t('Saving…')}
                  </span>
                ) : (
                  t('Save Password →')
                )}
              </Btn>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// AT SPLASH SCREEN — Galaxy Intro
// ═══════════════════════════════════════════════════════════════
function ATSplash({ userName, role, onComplete }) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState(0) // 0=enter, 1=hold, 2=exit
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 200)
    const t2 = setTimeout(() => setPhase(2), 2800)
    const t3 = setTimeout(() => onComplete(), 3500)
    
    // Smooth progress bar from 0 to 100
    const startTime = Date.now()
    const duration = 3000
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime
      const pct = Math.min((elapsed / duration) * 100, 100)
      setProgress(pct)
      if (pct >= 100) clearInterval(interval)
    }, 30)
    
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearInterval(interval) }
  }, [])

  // Generate galaxy stars
  const stars = useRef(
    Array.from({ length: 150 }).map((_, i) => ({
      x: Math.random() * 100,
      y: Math.random() * 100,
      size: Math.random() * 3 + 0.5,
      color: i % 5 === 0 ? '#F59E0B' : i % 5 === 1 ? '#22D3EE' : i % 5 === 2 ? '#06B6D4' : i % 5 === 3 ? '#D97706' : 'rgba(255,255,255,0.6)',
      glow: i % 3 === 0 ? 8 : i % 4 === 0 ? 4 : 0,
      delay: Math.random() * 3,
      duration: 2 + Math.random() * 4,
    }))
  ).current

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: '#050507',
        fontFamily: "'Outfit',sans-serif",
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Galaxy nebula glow */}
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <div
          className="splash-orb-1"
          style={{
            position: 'absolute', top: '20%', left: '30%',
            width: '500px', height: '500px',
            background: 'radial-gradient(circle, rgba(6,182,212,0.2) 0%, transparent 70%)',
            filter: 'blur(80px)',
          }}
        />
        <div
          className="splash-orb-2"
          style={{
            position: 'absolute', bottom: '15%', right: '20%',
            width: '600px', height: '600px',
            background: 'radial-gradient(circle, rgba(245,158,11,0.15) 0%, transparent 70%)',
            filter: 'blur(80px)',
          }}
        />
        <div
          className="splash-orb-3"
          style={{
            position: 'absolute', top: '50%', left: '60%',
            width: '400px', height: '400px',
            background: 'radial-gradient(circle, rgba(255,0,255,0.1) 0%, transparent 70%)',
            filter: 'blur(60px)',
          }}
        />
      </div>

      {/* Galaxy Stars */}
      {stars.map((star, i) => (
        <div
          key={i}
          className="star-twinkle-anim"
          style={{
            '--duration': star.duration + 's',
            '--delay': star.delay + 's',
            position: 'absolute',
            left: star.x + '%',
            top: star.y + '%',
            width: star.size + 'px',
            height: star.size + 'px',
            borderRadius: '50%',
            background: star.color,
            boxShadow: star.glow ? `0 0 ${star.glow}px ${star.color}` : 'none',
            opacity: phase >= 1 ? 1 : 0,
            transition: `opacity ${0.5 + Math.random()}s ease ${star.delay * 0.2}s`,
          }}
        />
      ))}

      {/* Brand Container */}
      <div style={{
        position: 'relative', zIndex: 2,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column',
      }}>
        {/* Glow behind logo */}
        <div
          className="splash-logo-glow"
          style={{
            position: 'absolute',
            width: '300px', height: '300px',
            background: 'radial-gradient(circle, rgba(34,211,238,0.3) 0%, transparent 70%)',
            filter: 'blur(40px)',
            zIndex: -1,
          }}
        />

        {/* Premium Image Logo — Bigger */}
        <img
          src={logoPremium}
          className="animate-slide-up-fade"
          style={{
            opacity: phase >= 1 ? 1 : 0, 
            transform: phase >= 1 ? 'scale(1)' : 'scale(0.8)',
            filter: phase >= 1 ? 'brightness(1)' : 'brightness(0)',
            transition: 'all 1.2s cubic-bezier(0.16, 1, 0.3, 1) 0.4s',
            width: '360px',
            height: 'auto',
            marginBottom: '20px',
          }}
        />

        {/* Welcome text */}
        <p style={{
          fontSize: '13px',
          color: 'rgba(255,255,255,0.4)',
          marginTop: '10px',
          fontWeight: 600,
          letterSpacing: '1px',
          opacity: phase >= 1 ? 1 : 0,
          transform: phase >= 1 ? 'translateY(0)' : 'translateY(10px)',
          transition: 'all 0.8s cubic-bezier(0.16, 1, 0.3, 1) 1.2s',
        }}>
          Welcome{userName ? `, ${userName.split(" ")[0]}` : ''} · {role === 'admin' ? 'Coach Panel' : 'Client Portal'}
        </p>

        {/* Loading progress bar — smooth fill to 100% */}
        <div style={{
          width: '200px', height: '3px',
          background: 'rgba(255,255,255,0.06)',
          borderRadius: '999px',
          marginTop: '30px',
          overflow: 'hidden',
          opacity: phase >= 1 ? 1 : 0,
          transition: 'opacity 0.5s ease 1s',
        }}>
          <div
            style={{
              width: `${progress}%`,
              height: '100%',
              borderRadius: '999px',
              background: 'linear-gradient(90deg, #22D3EE, #F59E0B)',
              boxShadow: '0 0 10px rgba(34,211,238,0.4)',
              transition: 'width 0.05s linear',
            }}
          />
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// SHARED UI PRIMITIVES
// Skeleton, EmptyState, Spinner and a global Toast system so every
// view loads, fails and empties the same way instead of ad-hoc
// pulsing text / alert() calls.
// ═══════════════════════════════════════════════════════════════
import { useState, useEffect, createContext, useContext, useCallback, useRef } from 'react'

// ─── Skeleton ──────────────────────────────────────────────────
export function Skeleton({ className = '', style }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-white/6 ${className}`}
      style={style}
    />
  )
}

export function SkeletonCard({ lines = 3 }) {
  return (
    <div className="bg-zinc-900 rounded-2xl border border-white/6 p-5 space-y-3">
      <Skeleton className="h-4 w-1/3" />
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className="h-3" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  )
}

/** Full-view loading state — replaces pulsing-text loaders. */
export function LoadingView({ label = 'Loading…', rows = 3 }) {
  return (
    <div className="space-y-4" role="status" aria-label={label}>
      <div className="flex items-center gap-2 text-zinc-500 text-xs font-bold uppercase tracking-widest">
        <Spinner size={14} /> {label}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonCard key={i} lines={2} />
      ))}
    </div>
  )
}

// ─── Spinner ───────────────────────────────────────────────────
export function Spinner({ size = 16, className = '' }) {
  return (
    <span
      className={`inline-block border-2 border-current border-t-transparent rounded-full animate-spin ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  )
}

// ─── EmptyState ────────────────────────────────────────────────
export function EmptyState({ icon = '🍽️', title, subtitle, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center py-10 px-5 ${className}`}>
      <div className="text-4xl mb-3 opacity-80">{icon}</div>
      {title && <p className="font-bold text-zinc-300 mb-1">{title}</p>}
      {subtitle && <p className="text-sm text-zinc-500 max-w-xs leading-relaxed">{subtitle}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

// ─── Esc-to-close for modals ───────────────────────────────────
export function useEscape(handler, active = true) {
  useEffect(() => {
    if (!active) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') handler?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handler, active])
}

// ─── Inline error banner with retry ────────────────────────────
export function ErrorBanner({ message, onRetry, className = '' }) {
  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 ${className}`}>
      <p className="text-red-400 text-sm font-semibold">⚠ {message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-bold transition flex-shrink-0"
        >
          Retry
        </button>
      )}
    </div>
  )
}

// ─── Toast system ──────────────────────────────────────────────
const ToastContext = createContext(null)

let toastId = 0

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef({})

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id))
    if (timers.current[id]) {
      clearTimeout(timers.current[id])
      delete timers.current[id]
    }
  }, [])

  const toast = useCallback((message, type = 'info', duration = 4000) => {
    const id = ++toastId
    setToasts(prev => [...prev.slice(-3), { id, message, type }])
    timers.current[id] = setTimeout(() => dismiss(id), duration)
    return id
  }, [dismiss])

  useEffect(() => {
    const t = timers.current
    return () => Object.values(t).forEach(clearTimeout)
  }, [])

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[300] flex flex-col gap-2 items-center pointer-events-none px-4 w-full max-w-sm">
        {toasts.map(t => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-center gap-2 px-4 py-3 rounded-2xl shadow-2xl border text-sm font-semibold animate-slide-up w-full ${
              t.type === 'error'
                ? 'bg-red-950/95 border-red-500/40 text-red-200'
                : t.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                  : 'bg-zinc-900/95 border-white/10 text-zinc-100'
            }`}
            style={{ animationDuration: '0.2s' }}
          >
            <span>{t.type === 'error' ? '⚠️' : t.type === 'success' ? '✅' : 'ℹ️'}</span>
            <span className="flex-1">{t.message}</span>
            <button
              onClick={() => dismiss(t.id)}
              className="text-current/60 hover:text-current transition px-1"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  // Fallback keeps components usable outside the provider (never crashes)
  return ctx || { toast: () => {}, dismiss: () => {} }
}

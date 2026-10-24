import { useState } from 'react'
import { S, Field, Btn } from './App'
import { supabase } from './supabaseClient'
import { syncLastSignInAt } from './authActivity'

// ═══════════════════════════════════════════════════════════════
// LOGIN PAGE
// ═══════════════════════════════════════════════════════════════

export function LoginPage({ users, onLogin, onNavigateSignup }) {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState('login') // 'login' | 'reset'
  const [resetSent, setResetSent] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [resetErr, setResetErr] = useState('')

  async function submit() {
    if (!email || !pw) {
      setErr('Please enter your credentials.')
      return
    }
    setLoading(true)
    setErr('')
    
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email,
        password: pw,
      })
      if (error) throw error
      const lastSignInAt = await syncLastSignInAt(data.user, new Date().toISOString())
      
      const { data: profile, error: profileErr } = await supabase
        .from('users')
        .select('*')
        .eq('id', data.user.id)
        .single()
        
      if (profileErr) throw profileErr
      
      onLogin({ ...profile, last_sign_in_at: lastSignInAt })
    } catch (err) {
      const msg = String(err?.message || '')
      if (err?.status === 400 || /invalid login credentials/i.test(msg)) {
        setErr('Invalid email or password.')
      } else if (/email not confirmed/i.test(msg)) {
        setErr('Please confirm your email address first (check your inbox).')
      } else if (!navigator.onLine || /failed to fetch|network/i.test(msg)) {
        setErr('You appear to be offline. Check your connection and try again.')
      } else {
        setErr('Sign in failed. Please try again in a moment.')
      }
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  async function sendReset() {
    if (!email) {
      setResetErr('Enter your email address first.')
      return
    }
    setResetLoading(true)
    setResetErr('')
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      })
      if (error) throw error
      setResetSent(true)
    } catch (err) {
      const msg = String(err?.message || '')
      if (!navigator.onLine || /failed to fetch|network/i.test(msg)) {
        setResetErr('You appear to be offline. Check your connection and try again.')
      } else {
        setResetErr('Could not send the reset email. Please try again.')
      }
      console.error(err)
    } finally {
      setResetLoading(false)
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center p-5 relative overflow-hidden"
      style={{ background: S.bg, fontFamily: "'Outfit',sans-serif" }}
    >
      {/* Decorative background */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute -top-40 -right-40 w-[500px] h-[500px] rounded-full animate-pulse-soft"
          style={{
            background:
              'radial-gradient(circle, rgba(245,158,11,0.15) 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute -bottom-40 -left-40 w-[500px] h-[500px] rounded-full animate-pulse-soft"
          style={{
            background:
              'radial-gradient(circle, rgba(16,185,129,0.08) 0%, transparent 70%)',
            animationDelay: '1s',
          }}
        />
        {/* Grid dots */}
        <svg
          className="absolute inset-0 w-full h-full opacity-20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="dots"
              x="0"
              y="0"
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="1.5" cy="1.5" r="1" fill="rgba(255,255,255,0.06)" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#dots)" />
        </svg>
      </div>

      <div className="w-full max-w-md relative z-10">
        {/* Brand */}
        <div className="text-center mb-10">
          <div
            className="inline-flex items-center justify-center w-20 h-20 rounded-3xl mb-5"
            style={{
              background: 'linear-gradient(135deg, #18181B, #09090B)',
              boxShadow: '0 0 0 1px rgba(245,158,11,0.2), 0 0 30px rgba(245,158,11,0.1), 0 20px 40px rgba(0,0,0,0.5)',
            }}
          >
            <span
              style={{
                fontFamily: "'Outfit',sans-serif",
                letterSpacing: '-2px',
              }}
              className="text-3xl font-black text-amber-400"
            >
              AT
            </span>
          </div>
          <h1 className="text-4xl font-black text-white tracking-tight">
            AT Fitness
          </h1>
          <p className="text-zinc-500 text-sm mt-1.5 font-medium">
            Coaching Platform · Admin & Client Portal
          </p>
        </div>

        {/* Card */}
        <div
          className="bg-zinc-900 rounded-3xl p-8"
          style={{ border: '1px solid rgba(255,255,255,0.06)', boxShadow: '0 8px 50px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.03)' }}
        >
          <h2 className="text-2xl font-black text-white mb-1">
            {view === 'reset' ? 'Reset password' : 'Welcome back'}
          </h2>
          <p className="text-zinc-500 text-sm mb-7">
            {view === 'reset'
              ? 'We will email you a link to choose a new password'
              : 'Sign in to access your dashboard'}
          </p>

          {view === 'reset' ? (
            resetSent ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm font-semibold">
                  <span>✓</span> Reset link sent to <span className="font-bold">{email}</span>. Check your inbox.
                </div>
                <Btn full size="lg" variant="outline" onClick={() => { setView('login'); setResetSent(false) }}>
                  ← Back to sign in
                </Btn>
              </div>
            ) : (
              <div className="space-y-4">
                <Field
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={setEmail}
                  placeholder="you@example.com"
                />
                {resetErr && (
                  <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-semibold">
                    <span>⚠</span> {resetErr}
                  </div>
                )}
                <Btn full size="lg" onClick={sendReset} disabled={resetLoading}>
                  {resetLoading ? (
                    <span className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Sending…
                    </span>
                  ) : (
                    'Send reset link →'
                  )}
                </Btn>
                <button
                  onClick={() => { setView('login'); setResetErr('') }}
                  className="w-full py-2 text-xs font-bold text-zinc-500 hover:text-amber-400 transition"
                >
                  ← Back to sign in
                </button>
              </div>
            )
          ) : (
          <div className="space-y-4">
            <Field
              label="Email Address"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
            />
            <Field
              label="Password"
              type="password"
              value={pw}
              onChange={setPw}
              placeholder="••••••••"
            />
            <div className="flex justify-end">
              <button
                onClick={() => { setView('reset'); setErr(''); setResetErr('') }}
                className="text-xs font-bold text-zinc-500 hover:text-amber-400 transition"
              >
                Forgot password?
              </button>
            </div>
          </div>
          )}
          <div className="mt-6">
            {err && view === 'login' && (
              <div className="mt-4 flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-semibold">
                <span>⚠</span> {err}
              </div>
            )}

            {view === 'login' && (
              <Btn
                onClick={submit}
                disabled={loading}
                size="lg"
                full
                className="mt-6"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Authenticating…
                  </span>
                ) : (
                  'Sign In →'
                )}
              </Btn>
            )}
          </div>



          <div className="mt-6 text-center text-sm font-medium text-zinc-400">
            Don't have an account?{' '}
            <button
              onClick={onNavigateSignup}
              className="font-bold text-amber-400 hover:text-amber-300 transition"
            >
              Sign up
            </button>
          </div>
        </div>
        <p className="text-center text-xs text-zinc-500 mt-6">
          © 2026 AT Fitness · Powered by Supabase Auth
        </p>
      </div>
    </div>
  )
}

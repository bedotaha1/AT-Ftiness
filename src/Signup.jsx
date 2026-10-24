import { useState } from 'react'
import { S, Field, Btn } from './App'
import { supabase } from './supabaseClient'
import emailjs from '@emailjs/browser'

// ═══════════════════════════════════════════════════════════════
// SIGNUP PAGE
// ═══════════════════════════════════════════════════════════════

export function SignupPage({ onNavigateLogin, onSignup }) {
  const [firstName, setFirstName] = useState('')
  const [secondName, setSecondName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit() {
    if (!firstName || !secondName || !email || !phone || !pw) {
      setErr('Please fill in all fields.')
      return
    }
    if (phone.length < 10) {
      setErr('Please enter a valid WhatsApp number.')
      return
    }
    setLoading(true)
    setErr('')
    
    try {
      const now = new Date()
      const end = new Date(now)
      end.setMonth(end.getMonth() + 1) // default 1 month subscription

      const { data, error } = await supabase.auth.signUp({
        email: email,
        password: pw,
        options: {
          data: {
            name: `${firstName} ${secondName}`,
            whatsapp: '+2' + phone.replace(/\D/g, ''),
            role: 'client',
            avatar: `${firstName[0] || ''}${secondName[0] || ''}`.toUpperCase(),
            // snake_case is the schema contract; camelCase kept for legacy readers
            subscription_start: now.toISOString(),
            subscription_end: end.toISOString(),
            subscriptionStart: now.toISOString(),
            subscriptionEnd: end.toISOString()
          }
        }
      })
      
      if (error) throw error

      const newUser = {
        id: data.user.id,
        email: email,
        ...data.user.user_metadata,
        subscription_start: now.toISOString(),
        subscription_end: end.toISOString(),
        membership_tier: 'pro',
        last_sign_in_at: data.user.last_sign_in_at || now.toISOString()
      }
      
      // Force update the public.users table immediately to ensure subscription
      // + whatsapp are set regardless of trigger state
      await supabase.from('users').update({ 
        whatsapp: '+2' + phone.replace(/\D/g, ''),
        subscription_start: now.toISOString(),
        subscription_end: end.toISOString(),
        membership_tier: 'pro',
        last_sign_in_at: data.user.last_sign_in_at || now.toISOString(),
        last_workout_date: now.toISOString()
      }).eq('id', data.user.id);
      
      // Send welcome email
      emailjs.send(
        'service_391iuws',
        'template_tp1nihi',
        {
          to_email: email,
          to_name: `${firstName} ${secondName}`,
          message: `Welcome to AT Fitness, ${firstName}! 🎉💪 Your account has been created. Log in to your portal to get started with your coaching journey!`,
        },
        'emIx2vjPvAIjhEeY-'
      ).catch(err => console.error('Welcome email error:', err))

      onSignup(newUser)
    } catch (error) {
      console.error('Error creating user: ', error)
      const msg = String(error?.message || '')
      if (/already (registered|exists)/i.test(msg) || error?.status === 422) {
        setErr('An account with this email already exists. Try signing in instead.')
      } else if (/password/i.test(msg)) {
        setErr('Password is too weak. Use at least 6 characters.')
      } else if (/email/i.test(msg)) {
        setErr('That email address looks invalid. Please check it.')
      } else if (!navigator.onLine) {
        setErr('You appear to be offline. Check your connection and try again.')
      } else {
        setErr('Failed to create account. Please try again.')
      }
      setLoading(false)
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
            Join Our Coaching Platform
          </p>
        </div>

        {/* Card */}
        <div
          className="bg-zinc-900 rounded-3xl p-8"
          style={{ border: '1px solid rgba(255,255,255,0.06)', boxShadow: '0 8px 50px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.03)' }}
        >
          <h2 className="text-2xl font-black text-white mb-1">
            Create an Account
          </h2>
          <p className="text-zinc-500 text-sm mb-7">
            Enter your details below to sign up
          </p>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="First Name"
                value={firstName}
                onChange={setFirstName}
                placeholder="John"
              />
              <Field
                label="Last Name"
                value={secondName}
                onChange={setSecondName}
                placeholder="Doe"
              />
            </div>
            <Field
              label="Email Address"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
            />
            <div className="flex flex-col gap-1">
              <label
                style={{ fontFamily: "'Outfit',sans-serif", letterSpacing: '0.08em' }}
                className="text-xs font-bold text-zinc-500 uppercase"
              >
                WhatsApp Number
              </label>
              <div className="flex items-center gap-0">
                <span
                  className="px-3 py-2.5 rounded-l-xl border border-r-0 border-white/6 bg-white/3 text-sm font-bold text-zinc-400 flex-shrink-0 select-none"
                  style={{ fontFamily: "'Outfit',sans-serif" }}
                >
                  +2
                </span>
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/\D/g, ''))}
                  placeholder="01XXXXXXXXX"
                  className="flex-1 px-3 py-2.5 rounded-r-xl text-white text-sm focus:outline-none transition placeholder-zinc-600"
                  style={{ fontFamily: "'Outfit',sans-serif", background: '#18181B', border: '1px solid rgba(255,255,255,0.08)' }}
                  onFocus={e => { e.target.style.borderColor = 'rgba(245,158,11,0.4)'; e.target.style.boxShadow = '0 0 0 3px rgba(245,158,11,0.1)' }}
                  onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.08)'; e.target.style.boxShadow = 'none' }}
                />
              </div>
            </div>
            <Field
              label="Password"
              type="password"
              value={pw}
              onChange={setPw}
              placeholder="••••••••"
            />
          </div>
          <div className="mt-6">
            {err && (
              <div className="mt-4 flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-semibold">
                <span>⚠</span> {err}
              </div>
            )}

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
                  Creating account…
                </span>
              ) : (
                'Sign Up →'
              )}
            </Btn>
          </div>

          <div className="mt-6 text-center text-sm font-medium text-zinc-400">
            Already have an account?{' '}
            <button
              onClick={onNavigateLogin}
              className="font-bold text-amber-600 hover:text-amber-400 transition"
            >
              Sign in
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

'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { track as trackGa } from '@/lib/analytics'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Spinner } from '@/components/ui/spinner'
import { ALL_PROFILES } from '@/lib/profiles/registry'
import { isPlanKey, PLANS, DEFAULT_PLAN, planKeyFor, segmentForType, trialEligible, TRIAL_MESSAGES, type PlanKey } from '@/lib/plans'
import { PlanComposer } from '@/components/pricing/plan-composer'
import { buildPhone } from '@/lib/booking-format'
import { GoogleButton } from '@/components/auth/google-button'
import { readDemoHandoff, clearDemoHandoff, type DemoHandoff } from '@/lib/demo/handoff'
import { track, getFunnelSession } from '@/lib/funnel/client'
import { organizationIdOf } from '@/lib/auth-claims'

const s = {
  label: { display: 'block', fontSize: 13, fontWeight: 500, color: '#888', marginBottom: 7, fontFamily: 'inherit' } as React.CSSProperties,
  wrap: { display: 'flex', alignItems: 'center', gap: 10, border: '1.5px solid #252525', borderRadius: 10, height: 48, paddingLeft: 12, transition: 'border-color .15s', background: '#141414' } as React.CSSProperties,
  input: { flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#ebebeb', fontSize: 14, height: '100%', paddingRight: 12, fontFamily: 'inherit' } as React.CSSProperties,
}

const TYPES = ALL_PROFILES.map(p => ({ value: p.type, label: `${p.emoji} ${p.displayName}` }))

const IconBuilding = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#555" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 21h18M3 7l9-4 9 4M4 11h16v10H4zM9 21v-4h6v4" />
  </svg>
)
const IconPhone = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#555" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.67 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.56 1.18h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.69a16 16 0 0 0 5.45 5.45l1.08-.87a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7a2 2 0 0 1 1.72 2.03z" />
  </svg>
)
const IconMail = () => (
  <svg width={18} height={18} viewBox="0 0 32 32" fill="#555">
    <path d="m30.853 13.87a15 15 0 0 0 -29.729 4.082 15.1 15.1 0 0 0 12.876 12.918 15.6 15.6 0 0 0 2.016.13 14.85 14.85 0 0 0 7.715-2.145 1 1 0 1 0 -1.031-1.711 13.007 13.007 0 1 1 5.458-6.529 2.149 2.149 0 0 1 -4.158-.759v-10.856a1 1 0 0 0 -2 0v1.726a8 8 0 1 0 .2 10.325 4.135 4.135 0 0 0 7.83.274 15.2 15.2 0 0 0 .823-7.455zm-14.853 8.13a6 6 0 1 1 6-6 6.006 6.006 0 0 1 -6 6z" />
  </svg>
)
const IconLock = () => (
  <svg width={18} height={18} viewBox="-64 0 512 512" fill="#555">
    <path d="m336 512h-288c-26.453125 0-48-21.523438-48-48v-224c0-26.476562 21.546875-48 48-48h288c26.453125 0 48 21.523438 48 48v224c0 26.476562-21.546875 48-48 48zm-288-288c-8.8125 0-16 7.167969-16 16v224c0 8.832031 7.1875 16 16 16h288c8.8125 0 16-7.167969 16-16v-224c0-8.832031-7.1875-16-16-16zm0 0" />
    <path d="m304 224c-8.832031 0-16-7.167969-16-16v-80c0-52.929688-43.070312-96-96-96s-96 43.070312-96 96v80c0 8.832031-7.167969 16-16 16s-16-7.167969-16-16v-80c0-70.59375 57.40625-128 128-128s128 57.40625 128 128v80c0 8.832031-7.167969 16-16 16zm0 0" />
  </svg>
)

interface FieldProps {
  label: string; icon: React.ReactNode; type: string; placeholder: string
  value: string; onChange: (v: string) => void; name: string
  hint?: string; minLength?: number; required?: boolean; autoFocus?: boolean
  prefix?: string; right?: React.ReactNode; inputMode?: 'tel' | 'email' | 'text'; autoComplete?: string
}

function Field({ label, icon, type, placeholder, value, onChange, name, hint, minLength, required, autoFocus, prefix, right, inputMode, autoComplete }: FieldProps) {
  const [focused, setFocused] = useState(false)
  return (
    <div>
      <label style={s.label}>{label}</label>
      <div style={{ ...s.wrap, borderColor: focused ? '#7c3aed' : '#252525' }}>
        {icon}
        {prefix && <span style={{ fontSize: 14, color: '#777', marginLeft: -2 }}>{prefix}</span>}
        <input
          name={name} type={type} placeholder={placeholder} value={value}
          onChange={e => onChange(e.target.value)}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          required={required} autoFocus={autoFocus} minLength={minLength}
          inputMode={inputMode} autoComplete={autoComplete}
          style={s.input}
        />
        {right}
      </div>
      {hint && <p style={{ fontSize: 11.5, color: '#6b6b6b', marginTop: 5 }}>{hint}</p>}
    </div>
  )
}

/** Teléfono del negocio: 10 dígitos de México (se guarda como 521…) o internacional con "+". */
function parseBusinessPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (raw.trim().startsWith('+')) {
    if (digits.startsWith('52')) return buildPhone('52', digits.slice(2))
    return digits.length >= 8 && digits.length <= 15 ? digits : ''
  }
  return buildPhone('52', digits)
}

export default function RegisterPage() {
  const router = useRouter()
  const supabase = createClient()
  const [loading, setLoading] = useState(false)
  const [showPass, setShowPass] = useState(false)
  const [paidSessionId, setPaidSessionId] = useState<string | null>(null)
  // Usuario que ya entró con Google pero aún no tiene negocio: solo falta crearlo
  const [googleUser, setGoogleUser] = useState<{ id: string; email: string; firstName: string } | null>(null)
  const [planKey, setPlanKey] = useState<PlanKey>(DEFAULT_PLAN)
  // Demo de la landing: lo que la IA armó con la descripción del negocio, para sembrarlo en la cuenta
  const [demo, setDemo] = useState<DemoHandoff | null>(null)
  // Si el navegador ya tiene una sesión con negocio, se le avisa y decide (no se le redirige en silencio)
  const [checking, setChecking] = useState(true)
  const [existing, setExisting] = useState<{ email: string; orgName: string | null; next: string } | null>(null)
  // Paso 1: cuenta (Google, correo y contraseña). Paso 2: negocio y plan. Con Google ya entró, así que va directo al 2
  const [stepState, setStepState] = useState<1 | 2>(1)
  const [form, setForm] = useState({
    businessName: '', email: '', password: '', whatsappNumber: '', businessType: 'barbershop',
  })
  const set = (k: keyof typeof form) => (v: string) => setForm(p => ({ ...p, [k]: v }))

  // El plan y el giro van de la mano: el tipo de negocio decide la base y el interruptor agrega el asistente
  function toggleAssistant() {
    setPlanKey(k => planKeyFor(segmentForType(form.businessType), !PLANS[k].bot))
  }
  function chooseType(type: string) {
    setForm(p => ({ ...p, businessType: type }))
    setPlanKey(k => planKeyFor(segmentForType(type), PLANS[k].bot))
  }

  // Compra directa desde el anuncio: llega de Stripe ya pagado (?session_id=...).
  // Desde la landing puede venir el plan elegido (?plan=agenda|asistente|pedidos).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const sid = params.get('session_id')
    if (sid) setPaidSessionId(sid)
    const plan = params.get('plan')
    if (isPlanKey(plan)) {
      setPlanKey(plan)
      const seg = PLANS[plan].segment
      if (seg === 'pedidos') setForm(p => ({ ...p, businessType: 'restaurant' }))
      else if (seg === 'tours') setForm(p => ({ ...p, businessType: 'tours' }))
    }
    // ?type= viene de la landing (ej. tours): fija el giro y con él el precio
    const type = params.get('type')
    if (type && ALL_PROFILES.some(pr => pr.type === type)) {
      setForm(p => ({ ...p, businessType: type }))
      setPlanKey(k => planKeyFor(segmentForType(type), PLANS[k].bot))
    }
    if (params.get('demo') === '1') {
      const h = readDemoHandoff()
      if (h) {
        setDemo(h)
        setForm(p => ({ ...p, businessName: p.businessName || h.plan.businessName }))
      }
    }
    supabase.auth.getUser().then(async ({ data }) => {
      const u = data.user
      if (!u) { setChecking(false); return }
      if (organizationIdOf(u)) {
        const info = await fetch('/api/onboarding/next').then(res => res.json()).catch(() => null)
        setExisting({ email: info?.email ?? u.email ?? '', orgName: info?.orgName ?? null, next: info?.next ?? '/appointments' })
        setChecking(false)
        return
      }
      const full = String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? '')
      setGoogleUser({ id: u.id, email: u.email ?? '', firstName: full.split(' ')[0] })
      setChecking(false)
    }).catch(() => setChecking(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Quien ya tiene negocio no registra otro: va directo al paso que le toca (pagar, o el asistente), sin pantallas de en medio
  async function goToNextStep() {
    try {
      const { next } = await fetch('/api/onboarding/next').then(res => res.json())
      router.replace(next ?? '/appointments')
    } catch {
      router.replace('/appointments')
    }
  }

  // Google ya inició sesión: si ya tiene negocio va al paso que le toca; si no, completa los datos aquí
  function handleGoogleSignedIn(u: { id: string; email?: string | null; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> }) {
    if (organizationIdOf(u)) { goToNextStep(); return }
    const full = String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? '')
    setGoogleUser({ id: u.id, email: u.email ?? '', firstName: full.split(' ')[0] })
  }

  const plan = PLANS[planKey]
  const step: 1 | 2 = googleUser ? 2 : stepState
  useEffect(() => { track('register_view'); trackGa('register_start', { plan: plan.key }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (step === 2) track('register_step2', form.businessType) }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  function goToStep(n: 1 | 2) {
    setStepState(n)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Paso 1 -> 2: el navegador ya validó correo y contraseña; la cuenta se crea hasta el final
  function handleNext(e: React.FormEvent) {
    e.preventDefault()
    if (form.password.length < 8) { toast.error('La contraseña debe tener al menos 8 caracteres'); return }
    goToStep(2)
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault()

    const whatsappNumber = parseBusinessPhone(form.whatsappNumber)
    if (!whatsappNumber) {
      toast.error('Escribe el WhatsApp de tu negocio con 10 dígitos')
      return
    }

    setLoading(true)
    const slug = form.businessName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')

    // 1. Crear usuario (con Google ya existe: solo falta su negocio)
    let userId: string
    let userEmail: string
    let hasSession = false
    if (googleUser) {
      userId = googleUser.id
      userEmail = googleUser.email
      hasSession = true
    } else {
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: form.email,
        password: form.password,
      })
      if (authError || !authData.user) {
        const already = /already|registered/i.test(authError?.message ?? '')
        toast.error(already ? 'Ese correo ya tiene una cuenta. Inicia sesión para continuar.' : (authError?.message ?? 'Error al crear la cuenta'))
        setLoading(false)
        setStepState(1)
        return
      }
      userId = authData.user.id
      userEmail = form.email
      hasSession = !!authData.session
    }

    // 2. Crear organización
    const res = await fetch('/api/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId,
        name: form.businessName,
        slug,
        whatsappNumber,
        email: userEmail,
        businessType: form.businessType,
        stripeSessionId: paidSessionId,
        demoPlan: demo ? { accent: demo.plan.accent, services: demo.plan.services } : undefined,
        funnelSession: getFunnelSession(),
      }),
    })
    const onboarding = await res.json().catch(() => null)
    if (!res.ok) {
      toast.error(onboarding?.error ?? 'Error al configurar el negocio')
      setLoading(false)
      return
    }

    // 3. Asegurar sesión activa (por si Supabase requiere confirmación de email)
    if (googleUser) {
      await supabase.auth.refreshSession() // para que la sesión ya traiga el negocio nuevo
    } else if (!hasSession) {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: form.email,
        password: form.password,
      })
      if (signInError) {
        toast.error('Cuenta creada. Inicia sesión para continuar.')
        router.push('/login')
        return
      }
    }

    clearDemoHandoff()
    // Si pagó desde el anuncio, la org ya quedó activa — directo al panel.
    // Si no, directo a Stripe con el plan que eligió en esta misma pantalla.
    router.push(onboarding?.alreadyPaid ? '/setup' : `/payment?auto=1&plan=${planKey}`)
    router.refresh()
  }

  const labels = paidSessionId ? ['Cuenta', 'Negocio'] : ['Cuenta', 'Negocio', 'Pago']
  const heading = step === 1
    ? (paidSessionId ? '¡Pago recibido! Crea tu cuenta' : 'Crea tu cuenta')
    : paidSessionId ? 'Activa tu negocio'
    : googleUser ? `Casi listo${googleUser.firstName ? `, ${googleUser.firstName}` : ''}` : 'Cuéntanos de tu negocio'
  const subheading = step === 1
    ? (paidSessionId ? 'Tu suscripción ya está pagada. Crea tu cuenta para activarla.' : 'Empieza con 7 días gratis en el plan básico.')
    : googleUser ? `Entraste con ${googleUser.email}. Solo falta lo de tu negocio.` : 'Elige tu plan y llena tres datos.'

  async function useAnotherAccount() {
    await supabase.auth.signOut()
    setExisting(null)
    router.refresh()
  }

  if (checking) {
    return <p style={{ color: '#8a8a8a', fontSize: 14, textAlign: 'center', padding: '40px 0', fontFamily: 'var(--font-geist-sans)' }}>Un momento…</p>
  }

  if (existing) {
    const dest = existing.next === '/payment' ? 'Elegir mi plan y pagar' : existing.next === '/setup' ? 'Ir a mi asistente' : 'Ir a mi panel'
    return (
      <div style={{ fontFamily: 'var(--font-geist-sans)' }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#ebebeb', letterSpacing: '-0.02em' }}>Ya tienes una sesión abierta</h1>
        <p style={{ marginTop: 8, fontSize: 14, lineHeight: 1.6, color: '#8a8a8a' }}>
          Este navegador está con <b style={{ color: '#ebebeb' }}>{existing.email}</b>{existing.orgName ? <> (negocio <b style={{ color: '#ebebeb' }}>{existing.orgName}</b>)</> : null}.
          {demo ? <> Tu demo de <b style={{ color: '#ebebeb' }}>{demo.plan.businessName}</b> sigue guardada.</> : null}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 22 }}>
          <button type="button" onClick={() => router.replace(existing.next)} style={{ background: '#7c3aed', border: 'none', color: '#fff', fontSize: 14, fontWeight: 600, borderRadius: 10, height: 50, cursor: 'pointer', fontFamily: 'inherit' }}>
            Continuar con esta cuenta · {dest} →
          </button>
          <button type="button" onClick={useAnotherAccount} style={{ background: 'transparent', border: '1px solid #2a2a2a', color: '#ebebeb', fontSize: 14, fontWeight: 500, borderRadius: 10, height: 50, cursor: 'pointer', fontFamily: 'inherit' }}>
            Salir y crear otra cuenta con otro correo
          </button>
        </div>
      </div>
    )
  }

  const submitStyle = { marginTop: 6, background: '#7c3aed', border: 'none', color: '#fff', fontSize: 14, fontWeight: 600, borderRadius: 10, height: 50, width: '100%', cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit', transition: 'opacity .15s' } as React.CSSProperties

  return (
    <div style={{ fontFamily: 'var(--font-geist-sans)' }}>
      {demo && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 18, padding: '12px 14px', borderRadius: 12, border: '1px solid #7c3aed55', background: '#7c3aed14', fontSize: 12.5, lineHeight: 1.5, color: '#d8ccff' }}>
          <span aria-hidden="true">✨</span>
          <span>Guardamos la demo de <b style={{ color: '#fff' }}>{demo.plan.businessName}</b>. Al terminar de registrarte, la IA te ayudará a convertirla en tu sitio real.</span>
        </div>
      )}

      {/* Progreso */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20, fontSize: 12 }}>
        {labels.map((label, i) => {
          const n = i + 1
          const state = n < step ? 'done' : n === step ? 'now' : 'next'
          return (
            <span key={label} style={{ display: 'contents' }}>
              {i > 0 && <span style={{ flex: 1, height: 1, background: n <= step ? '#7c3aed66' : '#252525' }} />}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: state === 'next' ? '#555' : '#c4b5fd', fontWeight: state === 'now' ? 600 : 500, whiteSpace: 'nowrap' }}>
                <span style={{ width: 18, height: 18, borderRadius: 99, fontSize: 10.5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: state === 'done' ? '#7c3aed' : 'transparent', border: `1.5px solid ${state === 'next' ? '#333' : '#7c3aed'}`, color: state === 'done' ? '#fff' : 'inherit' }}>
                  {state === 'done' ? '✓' : n}
                </span>
                {label}
              </span>
            </span>
          )
        })}
      </div>

      <div style={{ marginBottom: 22 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, color: '#ebebeb', letterSpacing: '-0.03em', marginBottom: 4 }}>{heading}</h1>
        <p style={{ fontSize: 13, color: paidSessionId ? '#10b981' : '#777' }}>{subheading}</p>
      </div>

      {/* ── Paso 1: cuenta ─────────────────────────────────────────── */}
      {step === 1 && (
        <form onSubmit={handleNext} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <GoogleButton
            onSignedIn={handleGoogleSignedIn}
            fallbackRedirectTo={`?plan=${planKey}${paidSessionId ? `&session_id=${paidSessionId}` : ''}${demo ? '&demo=1' : ''}`}
            disabled={loading}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0' }}>
            <div style={{ flex: 1, height: 1, background: '#252525' }} />
            <span style={{ fontSize: 12, color: '#555' }}>o con tu correo</span>
            <div style={{ flex: 1, height: 1, background: '#252525' }} />
          </div>

          <Field label="Correo electrónico" icon={<IconMail />} type="email" inputMode="email" placeholder="tu@negocio.com" name="email" value={form.email} onChange={set('email')} required autoFocus autoComplete="email" />
          <Field
            label="Contraseña" icon={<IconLock />} type={showPass ? 'text' : 'password'} placeholder="Mínimo 8 caracteres" name="password"
            value={form.password} onChange={set('password')} minLength={8} required autoComplete="new-password"
            right={
              <button type="button" onClick={() => setShowPass(v => !v)} aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                style={{ background: 'none', border: 'none', color: '#777', fontSize: 12, cursor: 'pointer', padding: '0 12px', fontFamily: 'inherit' }}>
                {showPass ? 'Ocultar' : 'Mostrar'}
              </button>
            }
          />
          <button type="submit" style={submitStyle}>Continuar →</button>
        </form>
      )}

      {/* ── Paso 2: negocio y plan ─────────────────────────────────── */}
      {step === 2 && (
        <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {!paidSessionId && (
            <div>
              <label style={s.label}>Tu plan</label>
              <div role="tablist" aria-label="Tipo de negocio" style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                {([['citas', 'Citas', 'barbershop'], ['tours', 'Tours', 'tours'], ['pedidos', 'Restaurantes', 'restaurant']] as const).map(([seg, label, defaultType]) => {
                  const active = segmentForType(form.businessType) === seg
                  return (
                    <button
                      key={seg}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => { if (!active) chooseType(defaultType) }}
                      style={{
                        flex: 1, padding: '8px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
                        border: `1.5px solid ${active ? '#7c3aed' : '#252525'}`, background: active ? '#7c3aed18' : '#141414', color: active ? '#c4b5fd' : '#777',
                      }}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              <PlanComposer segment={segmentForType(form.businessType)} assistant={PLANS[planKey].bot} onToggle={toggleAssistant} />
            </div>
          )}

          <Field label="Nombre del negocio" icon={<IconBuilding />} type="text" placeholder="Barbería El Estilo" name="businessName" value={form.businessName} onChange={set('businessName')} required autoFocus autoComplete="organization" />

          <div>
            <label style={s.label}>Tipo de negocio</label>
            <select
              value={form.businessType}
              onChange={e => chooseType(e.target.value)}
              style={{ ...s.wrap, width: '100%', paddingRight: 12, color: '#ebebeb', fontSize: 14, fontFamily: 'inherit', cursor: 'pointer', appearance: 'auto' }}
            >
              {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>

          <Field label="WhatsApp del negocio" icon={<IconPhone />} type="tel" inputMode="tel" prefix="+52" placeholder="624 123 4567" name="whatsappNumber" value={form.whatsappNumber} onChange={set('whatsappNumber')} hint="Tus 10 dígitos. Es el número donde recibirás los avisos." required autoComplete="tel-national" />

          <button type="submit" disabled={loading} style={submitStyle}>
            {loading ? <Spinner size={20} color="#fff" /> : paidSessionId ? 'Activar mi negocio →' : trialEligible(plan) ? 'Empezar 7 días gratis →' : `Continuar al pago · ${plan.priceLabel} MXN/mes →`}
          </button>
          {!paidSessionId && (
            <p style={{ textAlign: 'center', fontSize: 11.5, color: '#6b6b6b', marginTop: -4 }}>
              {trialEligible(plan)
                ? `Hoy no se te cobra nada. Después de 7 días: ${plan.priceLabel} MXN al mes. Cancela antes y no pagas.${plan.bot ? ` La prueba incluye hasta ${TRIAL_MESSAGES} mensajes del Asistente.` : ''}`
                : `Se cobra hoy el primer mes (${plan.priceLabel} MXN) y después cada mes. Cancela cuando quieras.`}
            </p>
          )}
          {!googleUser && (
            <button type="button" onClick={() => goToStep(1)} style={{ background: 'none', border: 'none', color: '#777', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', padding: 4 }}>
              ← Atrás
            </button>
          )}
        </form>
      )}

      {step === 1 && (
        <p style={{ textAlign: 'center', color: '#555', fontSize: 13, marginTop: 20 }}>
          ¿Ya tienes cuenta?{' '}
          <Link href="/login" style={{ color: '#7c3aed', fontWeight: 500, textDecoration: 'none' }}>
            Inicia sesión
          </Link>
        </p>
      )}
    </div>
  )
}

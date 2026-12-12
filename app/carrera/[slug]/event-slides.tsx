'use client'

import { useEffect, useRef, useState } from 'react'
import { cleanMxPhone } from '@/lib/events-free'
import { formatMxPhone } from '@/lib/phone-format'

interface Photo { src: string; alt?: string; pos?: string }
export interface PkgOption { name: string; price: number; label: string; includes?: string[]; kind?: 'race' | 'donation' }

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const FIELD = 'h-14 md:h-12 w-full rounded-2xl bg-white/[0.07] px-4 text-[17px] text-white outline-none ring-1 ring-inset ring-white/10 transition placeholder:text-white/35 focus:bg-white/[0.1] focus:ring-2 focus:ring-[#ffd60a]'
// Cursores de flecha para avanzar / regresar con un clic en los costados
const arrowCursor = (d: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='56' height='56'><circle cx='28' cy='28' r='26' fill='white' fill-opacity='.94'/><path d='${d}' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/></svg>`)}") 28 28`
const CUR_NEXT = arrowCursor('M21 28h14m-6-7 7 7-7 7')
const CUR_PREV = arrowCursor('M35 28H21m6-7-7 7 7 7')
const DOCK_FIELD = 'h-12 w-full rounded-full bg-white/10 px-5 text-[16px] text-white outline-none ring-1 ring-inset ring-white/15 transition placeholder:text-white/40 focus:bg-white/[0.14] focus:ring-2 focus:ring-[#ffd60a]'
// Escritorio con video de fondo: la vista se diseña sobre este lienzo y se escala completa a cada ventana, así todos la ven igual
const STAGE_W = 1536
const STAGE_H = 730
const digits = (v: string) => v.replace(/\D/g, '').length
// Los navegadores embebidos de Instagram/Facebook/TikTok/Line no exponen
// window.visualViewport de forma confiable (o no disparan sus eventos al
// abrir el teclado) — el hack de teclado de abajo depende por completo de
// eso, así que ahí el formulario se ve "mochado" (teclado tapando el campo,
// sin poder hacer scroll porque la página está bloqueada). En esos navegadores
// se usa scroll nativo normal en vez del layout tipo historia bloqueado.
function isFlakyInAppBrowser() {
  if (typeof navigator === 'undefined') return false
  return /Instagram|FBAN|FBAV|FB_IAB|Line\//i.test(navigator.userAgent)
}
export interface SlidesProps {
  slug: string; title: string; subtitle: string | null; organizer: string | null; description: string | null
  when: string; time: string; location: string | null; fromLabel: string
  flyer: string | null; gallery: Photo[]; packages: PkgOption[]
  closed: boolean; raceFull: boolean; racePast?: boolean; currency: string; spotsLeft: number | null; cancelado: boolean; debug?: boolean
  /** Evento gratuito con folio (/registro/[slug]): sin correo ni pago; pide nombre, WhatsApp y personas y entrega el folio. */
  free?: FreeInfo | null
  /** Video vertical de fondo (con audio): se activa con un toque en la pantalla de entrada. El póster es un .jpg junto al video. */
  video?: { src: string; poster: string } | null
}
export interface FreeInfo { schedule: string | null; entry: string; raffle: string | null; mapsUrl: string | null; contact: string | null; capacity: number | null; sponsors?: Sponsor[] }
export interface Sponsor { name: string; logo: string }

/** Logos de patrocinadores en tarjetas blancas (los logos suelen ser para fondo claro). */
function SponsorLogos({ list, h = 'h-10', row = false }: { list: Sponsor[]; h?: string; row?: boolean }) {
  return (
    <div className={row ? 'grid auto-cols-fr grid-flow-col gap-1.5' : 'flex flex-wrap items-center justify-center gap-2'}>
      {list.map(s => (
        <div key={s.logo} className={`${h} flex min-w-0 items-center justify-center rounded-xl bg-white ${row ? 'px-1.5 py-1' : 'max-w-[170px] px-2.5 py-1.5'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={s.logo} alt={s.name} title={s.name} className="h-full w-auto max-w-full object-contain" />
        </div>
      ))}
    </div>
  )
}
interface FreeDone { folio: string; firstName: string; whatsapp: boolean }

const CSS = () => `
.es-root{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Inter",system-ui,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.es-root h1,.es-root h2{text-wrap:balance}
.es-panel{transition:transform .9s cubic-bezier(.76,0,.2,1),opacity .6s ease}
.es-panel:not(.on) [data-a]{opacity:0}
.es-panel.on [data-a]{animation:es-rise .9s cubic-bezier(.16,1,.3,1) both;animation-delay:calc(var(--i,0)*110ms + 300ms)}
.es-panel.on .es-tile{animation:es-pop 1s cubic-bezier(.16,1,.3,1) both;animation-delay:calc(var(--i,0)*180ms + 400ms)}
.es-panel:not(.on) .es-tile{opacity:0}
.es-panel.on .es-tile img{animation:es-kb 10s cubic-bezier(.2,.6,.2,1) both;animation-delay:calc(var(--i,0)*180ms + 400ms)}
.es-kb{animation:es-kb 10s cubic-bezier(.2,.6,.2,1) both}
.es-bg{transition:opacity 1.8s ease}
.es-bg.show img{animation:es-kb 9s cubic-bezier(.2,.6,.2,1) both}
.es-root.cur-next{cursor:${CUR_NEXT},e-resize}
.es-root.cur-prev{cursor:${CUR_PREV},w-resize}
.es-root.cur-next button,.es-root.cur-prev button,.es-root.cur-next input,.es-root.cur-prev input{cursor:revert}
.es-scroll{scrollbar-width:none}.es-scroll::-webkit-scrollbar{display:none}
@keyframes es-rise{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes es-pop{from{opacity:0;transform:scale(.94) translateY(24px)}to{opacity:1;transform:none}}
@keyframes es-kb{from{transform:scale(1.1)}to{transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.es-panel,.es-panel [data-a],.es-tile,.es-tile img,.es-bg img,.es-kb{animation:none!important;transition:none!important}.es-panel:not(.on) [data-a],.es-panel:not(.on) .es-tile{opacity:1}}
`

export function EventSlides(p: SlidesProps) {
  const photoPanels = p.gallery.length >= 5 ? [p.gallery.slice(0, 5), p.gallery.slice(5, 10)].filter(g => g.length >= 3) : []
  const fr = p.free ?? null
  // Con rifa es la colecta de Kilómetros de Sonrisas (juguete + premio); sin rifa es una lista de reserva con folio
  const toys = !!fr?.raffle
  const captions = fr ? ['Cada juguete cuenta', 'Corre, disfruta y regala una sonrisa'] : ['Una mañana llena de energía', 'Corre, disfruta y haz que cada paso cuente']
  // La historia es también el registro: cada panel le pide al corredor una sola cosa y el último cierra y cobra
  const racePkgs = p.packages.filter(o => o.kind !== 'donation')
  const donPkgs = p.packages.filter(o => o.kind === 'donation')
  const moneyC = (n: number) => `${money(n)} ${p.currency === 'usd' ? 'USD' : 'MXN'}`
  const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: p.currency === 'usd' ? 'USD' : 'MXN', maximumFractionDigits: 0 })
  // Modalidad: correr (con un extra de donación opcional) o solo donar
  const [mode, setMode] = useState<'run' | 'donate'>(racePkgs.length && !(p.raceFull && donPkgs.length) ? 'run' : 'donate')
  const [donSel, setDonSel] = useState('')
  const [donCustom, setDonCustom] = useState('')
  const [extraSel, setExtraSel] = useState(0)
  const [extraCustom, setExtraCustom] = useState('')
  // La historia es también el registro: cada panel le pide al corredor una sola cosa y el último cierra y cobra
  const story = ['hero', ...(photoPanels[0] ? ['fotos0'] : []), 'info', ...(photoPanels[1] ? ['fotos1'] : [])]
  type Task = 'nombre' | 'telefono' | 'correo' | 'talla' | 'monto' | 'personas'
  // Si el paquete incluye playera se pide la talla; si no, el corredor solo da nombre, teléfono y correo
  const wantsShirt = racePkgs.some(o => o.includes?.some(i => /playera/i.test(i)))
  const TASKS = (fr ? ['nombre', 'telefono', 'personas'] : mode === 'donate' ? ['nombre', 'telefono', 'correo', 'monto'] : ['nombre', 'telefono', 'correo', ...(wantsShirt ? ['talla'] : [])]) as readonly Task[]
  const taskOf: Record<string, Task> = {}
  story.forEach((n, i) => { if (TASKS[i]) taskOf[n] = TASKS[i] })
  const extraTasks = TASKS.filter(t => !Object.values(taskOf).includes(t))
  const panels = [...story, 'cierre']
  const last = panels.length - 1

  const [idx, setIdx] = useState(p.cancelado ? last : 0)
  const [bg, setBg] = useState(0)
  const [tick, setTick] = useState(0)
  // Teclado del celular: el alto real es el del viewport visual y, con el teclado abierto, el contenido se compacta (no solo se desplaza)
  const [vvh, setVvh] = useState(0)
  const [vvTop, setVvTop] = useState(0)
  const [kb, setKb] = useState(false)
  const [kbInset, setKbInset] = useState(0)
  const [logoFailed, setLogoFailed] = useState(false)
  const baseH = useRef(0)
  const syncRef = useRef<() => void>(() => {})
  const openSeen = useRef(false)
  const debugRef = useRef<HTMLDivElement>(null)
  const [zone, setZone] = useState<'next' | 'prev' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // Video de fondo: arranca en silencio (autoplay) y el toque de "Entrar" activa el audio, que los navegadores no permiten sin un gesto
  const vref = useRef<HTMLVideoElement>(null)
  const [entered, setEntered] = useState(!p.video)
  const [muted, setMuted] = useState(true)
  const enter = () => {
    const v = vref.current
    if (v) {
      v.muted = false
      v.currentTime = 0
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}) })
      setMuted(v.muted)
    }
    setEntered(true)
  }
  const [stage, setStage] = useState<{ scale: number; w: number; h: number } | null>(null)
  useEffect(() => {
    if (!p.video) return
    const desktop = window.matchMedia('(min-width: 1024px) and (orientation: landscape) and (pointer: fine)')
    const fit = () => {
      if (!desktop.matches) return setStage(null)
      const scale = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H)
      // La dimensión que sobra se reparte: el lienzo crece a lo ancho o a lo alto, sin franjas vacías
      setStage({ scale, w: window.innerWidth / scale, h: window.innerHeight / scale })
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [p.video])
  const toggleMute = () => {
    const v = vref.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
    if (v.paused) v.play().catch(() => {})
  }
  const lock = useRef(false)
  const touch = useRef<{ x: number; y: number } | null>(null)

  const [form, setForm] = useState({ full_name: '', phone: '', email: '', birth_date: '', shirt_size: '', emergency_name: '', emergency_phone: '' })
  const [pkg, setPkg] = useState(racePkgs[0]?.name ?? '')
  const [showErr, setShowErr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [payErr, setPayErr] = useState('')
  const [emergencyOpen, setEmergencyOpen] = useState(false)
  const [extraOpen, setExtraOpen] = useState(true)
  const [birthText, setBirthText] = useState('')
  const [party, setParty] = useState(0)
  const [consent, setConsent] = useState(true)
  const [done, setDone] = useState<FreeDone | null>(null)
  const [fullNow, setFullNow] = useState(false)
  const maxParty = Math.max(1, Math.min(5, p.spotsLeft ?? 5))
  // Fecha de nacimiento con máscara dd/mm/aaaa (el selector nativo se ve roto en iPhone)
  const onBirth = (e: React.ChangeEvent<HTMLInputElement>) => {
    const d = e.target.value.replace(/\D/g, '').slice(0, 8)
    setBirthText([d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/'))
    const dd = +d.slice(0, 2), mm = +d.slice(2, 4), yy = +d.slice(4, 8)
    const ok = d.length === 8 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 && yy >= 1920 && yy <= new Date().getFullYear()
    setForm(f => ({ ...f, birth_date: ok ? `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}` : '' }))
  }
  const chosen = racePkgs.find(x => x.name === pkg) ?? racePkgs[0]
  const donPkg = donPkgs.find(o => o.name === donSel)
  const donAmount = mode === 'donate' ? (donPkg ? donPkg.price : donSel === 'otro' ? Math.round(Number(donCustom) || 0) : 0) : 0
  const extraAmount = mode === 'run' ? (extraSel === -1 ? Math.round(Number(extraCustom) || 0) : extraSel) : 0
  const total = mode === 'donate' ? donAmount : (chosen?.price ?? 0) + extraAmount
  const extraErr = mode === 'run' && extraSel === -1 && (extraAmount < 20 || extraAmount > 50000) ? 'El monto va de $20 a $50,000' : ''
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }))
  const errs: Record<Task, string> = {
    nombre: form.full_name.trim().length < 3 || (fr && form.full_name.trim().split(/\s+/).length < 2) ? 'Escribe tu nombre completo' : '',
    telefono: fr ? (cleanMxPhone(form.phone) ? '' : 'Tu WhatsApp debe tener 10 dígitos') : digits(form.phone) < 10 ? 'Escribe un teléfono de 10 dígitos' : '',
    correo: !fr && !/^\S+@\S+\.\S+$/.test(form.email.trim()) ? 'Escribe un correo válido' : '',
    talla: '',
    monto: mode === 'donate' && (donAmount < 20 || donAmount > 50000) ? 'Elige un monto (de $20 a $50,000)' : '',
    personas: fr && party < 1 ? 'Elige cuántas personas van' : '',
  }
  const required = (t: Task | undefined) => !t || !errs[t]
  const valid = (name: string) => name === 'cierre' ? !(errs.nombre || errs.telefono || errs.correo || errs.monto || errs.personas) : required(taskOf[name])

  // Avanzar se bloquea en el primer panel con su dato pendiente
  const go = (n: number) => {
    const target = Math.min(Math.max(n, 0), last)
    for (let i = idx; i < target; i++) if (!valid(panels[i])) { setShowErr(true); setIdx(i); return }
    setIdx(target)
  }

  async function pay() {
    const bad = story.findIndex(n => !required(taskOf[n]))
    if (bad >= 0) { setShowErr(true); setIdx(bad); return }
    if (!fr && mode === 'run' && total > 0 && !form.birth_date) { setShowErr(true); return }
    if (extraErr) { setPayErr(extraErr); return }
    if (fr && errs.personas) { setShowErr(true); return }
    setBusy(true); setPayErr('')
    if (fr) {
      try {
        const res = await fetch('/api/events/free-register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: p.slug, full_name: form.full_name, phone: form.phone, party_size: party, whatsapp_consent: consent }) })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) { setPayErr(data.error ?? 'No se pudo completar el registro'); if (data.full) setFullNow(true) }
        else setDone(data)
      } catch { setPayErr('Sin conexión, intenta de nuevo') }
      setBusy(false)
      return
    }
    try {
      const body = { slug: p.slug, ...form, phone: form.phone.replace(/\D/g, ''), emergency_phone: form.emergency_phone.replace(/\D/g, ''), mode, package: mode === 'run' ? chosen?.name : donPkg?.name ?? 'otro', donation_amount: mode === 'run' ? extraAmount : donAmount }
      const res = await fetch('/api/events/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json()
      if (!res.ok || !data.url) { setPayErr(data.error ?? 'No se pudo completar la inscripción'); setBusy(false); return }
      window.location.assign(data.url)
    } catch { setPayErr('Sin conexión, intenta de nuevo'); setBusy(false) }
  }

  // Portada: el fondo rota entre las fotos
  useEffect(() => {
    if (p.gallery.length < 2) return
    const t = setInterval(() => setBg(b => (b + 1) % p.gallery.length), 4500)
    return () => clearInterval(t)
  }, [p.gallery.length])

  useEffect(() => {
    if (isFlakyInAppBrowser()) return
    const vv = window.visualViewport
    if (!vv) return
    baseH.current = Math.max(window.innerHeight, vv.height)
    const sync = () => {
      const focused = !!document.activeElement?.matches('input,select,textarea')
      if (!focused) {
        // Sin campo enfocado el layout vuelve siempre al estado limpio (altura dinámica), idéntico en cada apertura
        baseH.current = Math.max(window.innerHeight, vv.height)
        openSeen.current = false
        setVvh(0); setVvTop(0); setKb(false); setKbInset(0)
        return
      }
      baseH.current = Math.max(baseH.current, vv.height)
      // Con un campo enfocado y el teclado aún sin salir se conserva la estimación
      if (baseH.current - vv.height > 120) { openSeen.current = true; setVvh(vv.height); setVvTop(vv.offsetTop); setKb(true) }
      else if (openSeen.current) {
        // El teclado se cerró sin perder el foco (p. ej. el autorrelleno de Chrome): el layout vuelve completo
        openSeen.current = false
        setVvh(0); setVvTop(0); setKb(false); setKbInset(0)
      }
    }
    syncRef.current = sync
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => { vv.removeEventListener('resize', sync); vv.removeEventListener('scroll', sync) }
  }, [])

  // Diagnóstico (?debug=1): solo muestra medidas en vivo
  useEffect(() => {
    if (!p.debug) return
    const t = setInterval(() => {
      const d = debugRef.current, vv = window.visualViewport
      if (!d || !vv) return
      d.textContent = `inner ${Math.round(window.innerHeight)} · vv ${Math.round(vv.height)} · top ${Math.round(vv.offsetTop)} · scrollY ${Math.round(window.scrollY)} · base ${Math.round(baseH.current)} · foco ${document.activeElement?.tagName ?? '-'} · root ${Math.round(root.current?.getBoundingClientRect().height ?? 0)} · kb ${kb ? 1 : 0}`
    }, 150)
    return () => clearInterval(t)
  }, [p.debug, kb])

  // La página nunca se desplaza: iOS mueve el viewport visual y el contenedor lo sigue, sin forzar el scroll
  useEffect(() => {
    if (isFlakyInAppBrowser()) return // deja scroll nativo — ver isFlakyInAppBrowser arriba
    const h = document.documentElement, b = document.body
    const prev = [h.style.overflow, b.style.overflow, h.style.overscrollBehavior, b.style.cssText]
    h.style.overflow = 'hidden'; b.style.overflow = 'hidden'; h.style.overscrollBehavior = 'none'
    // El documento no puede desplazarse: así iOS no mueve la página al abrir el teclado (scrollY queda en 0)
    b.style.position = 'fixed'; b.style.inset = '0'; b.style.width = '100%'; b.style.height = '100%'
    return () => { h.style.overflow = prev[0]; h.style.overscrollBehavior = prev[2]; b.style.cssText = prev[3] }
  }, [])

  useEffect(() => {
    if (!p.video) return
    const onVis = () => {
      const v = vref.current
      if (!v) return
      if (document.hidden) v.pause()
      else v.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [p.video])

  // Celular: en vez del mosaico, un bloque grande que va alternando las fotos
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 3200)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,select,textarea')) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') go(idx + 1)
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') go(idx - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Con mouse: el costado derecho avanza y el izquierdo regresa (no en formularios ni controles)
  function zoneAt(e: React.MouseEvent): 'next' | 'prev' | null {
    if (typeof window === 'undefined' || !window.matchMedia('(pointer: fine)').matches) return null
    if ((e.target as HTMLElement).closest('input,select,textarea,button,a,label,nav,[data-nonav]')) return null
    const x = e.clientX / window.innerWidth
    if (x > 0.7 && idx < last) return 'next'
    if (x < 0.3 && idx > 0) return 'prev'
    return null
  }

  function onWheel(e: React.WheelEvent) {
    if (lock.current || Math.abs(e.deltaY) < 30) return
    const el = root.current?.querySelector<HTMLElement>('.es-panel.on .es-scroll')
    if (el && el.scrollHeight > el.clientHeight + 2) {
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2
      const atStart = el.scrollTop <= 0
      if ((e.deltaY > 0 && !atEnd) || (e.deltaY < 0 && !atStart)) return
    }
    lock.current = true
    go(idx + (e.deltaY > 0 ? 1 : -1))
    setTimeout(() => { lock.current = false }, 900)
  }

  const closedLabel = fr && (p.spotsLeft === 0 || fullNow) ? 'Cupo lleno' : fr ? 'El registro está cerrado' : 'Las inscripciones están cerradas'
  const timeLabel = fr || p.video ? 'Horario' : 'Salida'
  const timeValue = fr?.schedule ?? p.time
  const ACCENT = 'bg-[#ffd60a] text-black'
  const primary = `h-14 max-md:h-12 w-full rounded-full ${ACCENT} text-[17px] font-semibold transition hover:brightness-105 active:scale-[.985] disabled:opacity-60`
  const eyebrow = 'text-[12px] font-semibold uppercase tracking-[0.18em] text-white/55'
  const h2 = 'text-[2.4rem] font-semibold leading-[1.04] tracking-[-0.035em] md:text-[3.4rem]'
  const logo = p.flyer ? p.flyer.replace(/\.\w+$/, '-logo.png') : null
  const shortPlace = (p.location ?? '').split(',').slice(0, 2).join(',')
  const dayLine = p.when.replace(/^\w+,\s*/, '').replace(/ de \d{4}$/, '')
  const dateLine = `${p.when.replace(/^\w+,\s*/, '')}${p.time ? ' · ' + p.time : ''}`
  const tileCls = ['col-span-2 md:row-span-2', '', '', '', '']
  const card = 'overflow-hidden rounded-[26px] es-tile bg-white/5'
  const bars = (k: number) => <div className="flex flex-1 gap-1.5">{panels.map((_, n) => <span key={n} className={`h-[3px] flex-1 rounded-full transition-colors duration-500 ${n <= k ? 'bg-[#ffd60a]' : 'bg-white/20'}`} />)}</div>

  // El dato que se pide en cada panel de la historia
  const sizesRow = (onPick?: () => void) => (
    <div className="grid grid-cols-6 gap-1.5 md:flex md:flex-wrap md:gap-2">
      {SIZES.map(z => <button type="button" key={z} onClick={() => { const on = form.shirt_size === z; setForm(f => ({ ...f, shirt_size: on ? '' : z })); if (!on) onPick?.() }} className={`h-11 rounded-full text-[14px] font-semibold ring-1 ring-inset transition md:min-w-12 md:px-4 md:text-[15px] ${form.shirt_size === z ? 'bg-[#ffd60a] text-black ring-[#ffd60a]' : 'text-white/85 ring-white/25 hover:ring-white/55'}`}>{z}</button>)}
    </div>
  )
  const partyRow = (onPick?: () => void) => (
    <div className="grid grid-cols-5 gap-1.5 md:gap-2">
      {Array.from({ length: maxParty }, (_, i) => i + 1).map(n => <button type="button" key={n} onClick={() => { setParty(n); onPick?.() }} className={`h-11 rounded-full text-[15px] font-semibold ring-1 ring-inset transition ${party === n ? 'bg-[#ffd60a] text-black ring-[#ffd60a]' : 'text-white/85 ring-white/25 hover:ring-white/55'}`}>{n}</button>)}
    </div>
  )
  const chip = (on: boolean) => `shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[14px] font-medium ring-1 ring-inset transition ${on ? 'bg-[#ffd60a] text-black ring-[#ffd60a]' : 'text-white/80 ring-white/25 hover:ring-white/50'}`
  const donChips = (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {donPkgs.map(o => <button type="button" key={o.name} onClick={() => setDonSel(o.name)} className={chip(donSel === o.name)}>{o.name} · {o.label}</button>)}
        <button type="button" onClick={() => setDonSel('otro')} className={chip(donSel === 'otro')}>Otro monto</button>
      </div>
      {donSel === 'otro' && <input value={donCustom} onChange={e => setDonCustom(e.target.value.replace(/\D/g, '').slice(0, 5))} inputMode="numeric" placeholder="Monto en pesos (mínimo $20)" className={DOCK_FIELD} />}
    </div>
  )
  const cfg: Record<Task, { q: string; sub: string; input: React.ReactNode | null }> = {
    nombre: { q: '¿Cómo te llamas?', sub: 'Empecemos por tu nombre.', input: <input value={form.full_name} onChange={set('full_name')} placeholder="Nombre completo" autoComplete="name" className={DOCK_FIELD} /> },
    telefono: { q: '¿Cuál es tu WhatsApp?', sub: fr ? (toys ? 'Ahí te llega tu folio para la rifa.' : 'Ahí te llega tu folio de reserva.') : 'Te mantendremos informado del evento.', input: <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: formatMxPhone(e.target.value) }))} type="tel" inputMode="tel" placeholder="314 123 4567" autoComplete="tel" maxLength={16} className={DOCK_FIELD} /> },
    personas: { q: '¿Cuántas personas van?', sub: 'Contándote a ti, de 1 a 5.', input: null },
    correo: { q: '¿A qué correo te confirmamos?', sub: 'Ahí llegará tu confirmación.', input: <input value={form.email} onChange={set('email')} type="email" placeholder="tucorreo@ejemplo.com" autoComplete="email" className={DOCK_FIELD} /> },
    talla: { q: '¿Qué talla de playera usas?', sub: 'Toca una talla o presiona Omitir.', input: null },
    monto: { q: '¿Con cuánto quieres ayudar?', sub: 'Elige un monto o escribe el tuyo.', input: donChips },
  }
  // Cierre del evento gratuito: resumen, consentimiento y folio al terminar
  const row = 'flex justify-between gap-4 py-3 max-md:py-1'
  const freeClose = done ? (
    <div data-a style={{ ['--i' as string]: 1 }} className="space-y-4 text-center max-md:space-y-3">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#ffd60a] text-2xl text-black max-md:hidden">✓</div>
      <p className="text-[17px] text-white/70">¡Listo, {done.firstName}! Tu folio es</p>
      <p className="text-[3rem] font-semibold leading-none tracking-[-0.03em] text-[#ffd60a]">{done.folio}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/events/qr?code=${encodeURIComponent(done.folio)}`} alt={`QR del folio ${done.folio}`} className="mx-auto h-40 w-40 rounded-2xl bg-white p-2 max-md:h-32 max-md:w-32" />
      <p className="text-[15px] leading-snug text-white/60">
        {done.whatsapp ? 'También te lo mandamos por WhatsApp. ' : ''}Toma captura y preséntalo {toys ? 'el día del evento. Para el premio debes quedarte hasta el final.' : 'en la entrada.'}
      </p>
      {fr && <p className="text-[15px] text-white/80">{toys ? `🧸 Lleva ${fr.entry}.` : `🎟️ ${fr.entry}.`}</p>}
      {!!fr?.sponsors?.length && <div className="space-y-2 pt-1"><p className="text-[12px] text-white/45">Gracias a nuestros patrocinadores</p><SponsorLogos list={fr.sponsors} h="h-8" row /></div>}
    </div>
  ) : (
    <div data-a style={{ ['--i' as string]: 1 }} className="space-y-3 max-md:space-y-2">
      {extraTasks.map(t => <div key={t}><p className="mb-1.5 px-1 text-[13px] text-white/50">{cfg[t].q}</p>{t === 'personas' ? partyRow() : cfg[t].input}</div>)}
      <div className="divide-y divide-white/10 rounded-2xl bg-white/[0.05] px-4 text-[15px] max-md:text-[14px] ring-1 ring-inset ring-white/10">
        <div className={row}><span className="text-white/55">Nombre</span><b className="truncate font-medium">{form.full_name || '—'}</b></div>
        <div className={row}><span className="text-white/55">WhatsApp</span><span>{form.phone || '—'}</span></div>
        <div className={row}><span className="text-white/55">Personas</span><span>{party || '—'}</span></div>
        <div className="flex items-baseline justify-between gap-4 py-4 text-xl max-md:py-2"><span className="font-semibold">{toys ? 'Inscripción' : 'Reserva'}</span><b className="text-right text-[15px] font-semibold text-[#ffd60a]">{toys ? 'Un juguete · Gratis' : 'Gratis'}</b></div>
      </div>
      <label className="flex items-start gap-3 rounded-2xl bg-white/[0.05] px-4 py-3 text-[14px] leading-snug text-white/75 ring-1 ring-inset ring-white/10 max-md:py-2">
        <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#ffd60a]" />
        <span>Acepto recibir mensajes por WhatsApp sobre este evento (mi folio y recordatorios).</span>
      </label>
      {showErr && (errs.nombre || errs.telefono || errs.personas) && <p className="px-1 text-[13px] text-[#ff9f0a]">{errs.nombre || errs.telefono || errs.personas}</p>}
      {payErr && <p className="px-1 text-[13px] text-[#ff9f0a]">{payErr}</p>}
      <button type="button" disabled={busy} onClick={pay} className={primary}>{busy ? 'Registrando…' : 'Obtener mi folio'}</button>
      <button type="button" onClick={() => go(idx - 1)} className="mx-auto block pt-1 text-[15px] text-white/55 transition hover:text-white">‹ Atrás</button>
    </div>
  )

  const dock = (name: string) => {
    const t = taskOf[name]
    if (p.closed) return null
    if (!t) {
      // Paneles de solo fotos: un botón claro para avanzar
      if (name === 'cierre') return null
      return (
        <div data-nonav style={{ bottom: kb ? 12 + kbInset : 84 }} className="absolute inset-x-0 z-10 flex justify-center px-4">
          <button type="button" onClick={() => go(panels.indexOf(name) + 1)} className={`h-12 w-full max-w-xl rounded-full text-[17px] font-semibold md:h-11 md:max-w-[380px] md:text-[15px] shadow-lg transition hover:brightness-105 active:scale-[.985] ${ACCENT}`}>Continuar →</button>
        </div>
      )
    }
    const k = panels.indexOf(name)
    const c = cfg[t]
    return (
      <div data-nonav style={{ bottom: kb ? 12 + kbInset : 84 }} className="absolute inset-x-0 z-10 flex justify-center px-4 transition-[bottom] duration-300 ease-out">
        <form data-a style={{ ['--i' as string]: 6 }} onSubmit={e => { e.preventDefault(); go(k + 1) }} className="w-full max-w-xl space-y-3 rounded-[28px] bg-black/55 p-4 ring-1 ring-white/15 backdrop-blur-2xl md:max-w-[412px] md:space-y-2 md:[&_input]:h-11 md:[&_input]:text-[15px]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[19px] font-semibold tracking-[-0.02em] md:text-[13px] md:font-normal md:tracking-normal md:text-white/50">{c.q}</p>
              <p className="text-[14px] text-white/55 max-md:hidden md:text-[13px] md:text-white/40">{c.sub}</p>
            </div>
            {t === 'talla' && <button type="submit" className={`shrink-0 rounded-full px-4 py-1.5 text-[14px] font-semibold transition ${form.shirt_size ? ACCENT : 'text-white/85 ring-1 ring-inset ring-white/30 hover:bg-white/10'}`}>{form.shirt_size ? 'Continuar' : 'Omitir'}</button>}
          </div>
          {name === 'hero' && !kb && racePkgs.length > 0 && donPkgs.length > 0 && (
            <div className="grid grid-cols-2 gap-1 rounded-full bg-white/10 p-1 text-[14px] font-semibold">
              <button type="button" disabled={p.raceFull} onClick={() => setMode('run')} className={`rounded-full py-2 transition disabled:opacity-40 ${mode === 'run' ? 'bg-white text-black' : 'text-white/75'}`}>{p.racePast ? 'Carrera finalizada' : p.raceFull ? 'Lugares agotados' : 'Voy a correr'}</button>
              <button type="button" onClick={() => setMode('donate')} className={`rounded-full py-2 transition ${mode === 'donate' ? 'bg-white text-black' : 'text-white/75'}`}>Solo quiero donar</button>
            </div>
          )}
          {name === 'hero' && !kb && mode === 'run' && racePkgs.length > 1 && (
            <div className={`grid gap-2 ${racePkgs.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
              {racePkgs.map(o => <button type="button" key={o.name} onClick={() => setPkg(o.name)} className={`flex min-h-[3.25rem] flex-col md:min-h-[2.75rem] md:!text-[12px] items-center justify-center gap-0.5 rounded-2xl px-2 py-1.5 text-center text-[13px] font-medium leading-tight ring-1 ring-inset transition ${pkg === o.name ? 'bg-[#ffd60a] text-black ring-[#ffd60a]' : 'text-white/80 ring-white/25 hover:ring-white/50'}`}><span>{o.name}</span><span className="text-[15px] font-semibold md:text-[13px]">{o.label}</span></button>)}
            </div>
          )}
          {t === 'personas'
            ? partyRow(() => setTimeout(() => setIdx(i => Math.max(i, k + 1)), 260))
            : t === 'talla'
            ? sizesRow(() => setTimeout(() => go(k + 1), 260))
            : (
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">{c.input}</div>
                <button type="submit" aria-label="Continuar" className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-xl font-semibold md:h-11 md:w-11 md:text-[15px] transition hover:brightness-105 active:scale-95 ${ACCENT}`}>→</button>
              </div>
            )}
          {showErr && errs[t] && <p className="px-1 text-[13px] text-[#ff9f0a]">{errs[t]}</p>}
        </form>
      </div>
    )
  }

  return (
    <div ref={root} className={`es-root fixed left-0 top-0 h-dvh w-full overflow-hidden bg-[#070907] text-white ${zone ? `cur-${zone}` : ''}`} onWheel={onWheel}
      style={stage ? { width: stage.w, height: stage.h, transform: `scale(${stage.scale})`, transformOrigin: '0 0', ['--vh' as string]: `${stage.h / 100}px` } : vvh ? { height: vvh, top: vvTop, ['--vh' as string]: `${vvh / 100}px` } : { ['--vh' as string]: '1dvh' }}
      onBlurCapture={() => {
        // Al soltar el foco el layout vuelve de inmediato (sin esperar al teclado)
        setTimeout(() => { if (!document.activeElement?.matches('input,select,textarea')) { setKb(false); setVvh(0); setVvTop(0); setKbInset(0) } }, 120)
      }}
      onFocusCapture={e => {
        const el = e.target as HTMLElement
        // En cuanto se toca un campo en celular el layout se compacta, sin esperar a que el teclado termine de subir
        if (el.matches('input,select,textarea') && window.matchMedia('(pointer: coarse)').matches) {
          // Siempre se recalcula al abrir (también la segunda vez); si el teclado ya estaba abierto se respeta la medida real
          if (!kb) { setVvh(Math.round(window.innerHeight * 0.58)); setVvTop(0) }
          setKb(true)
          let n = 0
          const t = setInterval(() => { syncRef.current(); if (++n > 16) clearInterval(t) }, 100)
          const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
          setKbInset(ios ? 8 : 0)
        }
        const sc = el.matches('input,select,textarea') ? el.closest<HTMLElement>('.es-scroll') : null
        // Solo se desplaza el formulario interno; la pantalla principal nunca se mueve
        if (sc) setTimeout(() => { const r = el.getBoundingClientRect(), c = sc.getBoundingClientRect(); sc.scrollTo({ top: sc.scrollTop + (r.top - c.top) - c.height / 3, behavior: 'smooth' }) }, 320)
        if (root.current) root.current.scrollTop = 0
      }}
      onMouseMove={e => { const z = zoneAt(e); if (z !== zone) setZone(z) }}
      onMouseLeave={() => setZone(null)}
      onClick={e => { if (p.video && !entered && !(e.target as HTMLElement).closest('input,select,textarea,button,a,label,nav,[data-nonav]')) { enter(); return } const z = zoneAt(e); if (z) go(idx + (z === 'next' ? 1 : -1)) }}
      onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
      onTouchEnd={e => {
        const t = touch.current; if (!t) return
        if ((e.target as HTMLElement).closest('input,select,textarea')) { touch.current = null; return }
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) go(idx + (dx < 0 ? 1 : -1))
        touch.current = null
      }}>
      <style>{CSS()}</style>
      {p.video && (
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
          <video ref={vref} src={p.video.src} poster={p.video.poster} autoPlay muted loop playsInline preload="auto" className="h-full w-full object-cover md:object-[center_44%]" />
          <div className="absolute inset-0 bg-[#070907]/30" />
          <div className="absolute inset-x-0 bottom-0 h-[78%] bg-gradient-to-t from-[#070907] via-[#070907]/75 to-transparent" />
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#070907]/60 to-transparent" />
          {/* Fuera del primer panel el video se oscurece: así el texto grabado en él no choca con el contenido */}
          <div className={`absolute inset-0 bg-[#070907]/65 backdrop-blur-[2px] transition-opacity duration-500 ${idx === 0 ? 'opacity-0' : 'opacity-100'}`} />
        </div>
      )}
      {p.debug && <div ref={debugRef} className="pointer-events-none absolute left-1 top-1 z-50 max-w-[96%] rounded bg-black/80 px-2 py-1 font-mono text-[10px] leading-tight text-lime-300" />}

      {panels.map((name, i) => {
        const on = i === idx
        return (
          <section key={name} aria-hidden={!on} {...(!on ? { inert: true } : {})} className={`es-panel absolute inset-0 ${on ? 'on' : ''}`}
            style={{ transform: `translateX(${(i - idx) * 100}%)`, opacity: Math.abs(i - idx) > 1 ? 0 : 1 }}>

            {name === 'hero' && (
              <div className="relative h-full">
                <div className={`absolute inset-x-0 top-0 h-[calc(100dvh-300px)] overflow-hidden md:inset-0 md:h-auto ${p.video ? 'hidden' : ''}`}>
                  {p.gallery.map((g, k) => (
                    <div key={g.src} className={`es-bg absolute inset-0 overflow-hidden ${k === bg ? 'show opacity-100' : 'opacity-0'}`}>
                      {/* pos = encuadre de la foto en pantalla ancha (p. ej. "center 80%" para no cortar los pies) */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={g.src} alt="" style={g.pos ? { ['--pos' as string]: g.pos } : undefined} className={`h-full w-full object-cover max-md:object-[center_20%] ${g.pos ? 'md:[object-position:var(--pos)]' : ''}`} />
                    </div>
                  ))}
                  <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(7,9,7,.3),rgba(7,9,7,.8)_75%)] max-md:hidden" />
                  <div className="absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-[#070907] via-[#070907]/70 to-transparent md:hidden" />
                </div>
                {/* El degradado va anclado al área visible (no a la foto), así siempre hay contraste detrás del texto y la tarjeta */}
                <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-[72%] bg-gradient-to-t from-[#070907]/95 via-[#070907]/60 to-transparent transition-opacity duration-300 md:h-1/2 md:via-transparent md:opacity-100 ${kb ? 'opacity-100' : 'opacity-0'}`} />
                <div style={{ ['--hb' as string]: `${kb ? 150 + kbInset : 300}px` }} className="absolute inset-x-0 bottom-[var(--hb)] px-6 text-center transition-[bottom] duration-300 ease-out md:inset-0 md:flex md:items-center md:justify-center md:pb-44">
                  <div className="relative mx-auto max-w-4xl pb-3 md:pb-0">
                    {/* Evento gratuito sin fotos: el logo oficial encabeza la portada */}
                    {fr && !p.gallery.length && p.flyer && !kb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img data-a style={{ ['--i' as string]: 0 }} src={logo && !logoFailed ? logo : p.flyer} onError={() => setLogoFailed(true)} alt={`Logo de ${p.title}`} className="mx-auto mb-5 h-44 w-auto rounded-[24px] shadow-2xl shadow-black/60 md:mb-6 md:h-56" />
                    )}
                    {p.organizer && !kb && <p data-a style={{ ['--i' as string]: 0 }} className="text-[12px] font-semibold uppercase tracking-[0.22em] text-[#ffd60a] md:text-[13px]">{p.organizer}</p>}
                    <h1 data-a style={{ ['--i' as string]: 1 }} className={`font-semibold leading-[.95] tracking-[-0.05em] ${kb ? 'text-[2.6rem]' : `mt-1 md:mt-4 ${p.video ? 'text-[2.9rem] md:text-[6rem]' : 'text-[3.6rem] md:text-[clamp(3.6rem,13vw,9.5rem)]'}`}`}>{p.title}</h1>
                    {p.subtitle && !kb && <p data-a style={{ ['--i' as string]: 2 }} className={`mx-auto max-w-xl text-white/80 md:mt-4 md:text-2xl ${p.video ? 'mt-2 text-lg' : 'mt-4 text-xl max-md:hidden'}`}>{p.subtitle}</p>}
                    {p.racePast && !p.closed && !kb && <p data-a style={{ ['--i' as string]: 3 }} className="mt-2 text-[15px] font-medium text-[#ffd60a]">La carrera ya se realizó. Aún puedes donar.</p>}
                    {!kb && <p data-a style={{ ['--i' as string]: 3 }} className="mt-2 text-[16px] text-white/75 md:mt-3 md:text-[17px]">{dateLine}<span className="max-md:hidden">{p.location ? ` · ${p.location}` : ''}</span></p>}
                    {p.spotsLeft !== null && p.spotsLeft > 0 && p.spotsLeft <= 50 && !kb && <p data-a style={{ ['--i' as string]: 4 }} className="mt-2 text-sm text-[#ffd60a]">Quedan {p.spotsLeft} lugares</p>}
                  </div>
                </div>
                {p.closed && <p className="absolute bottom-28 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white/10 px-5 py-2 text-[15px] font-medium backdrop-blur-xl">{closedLabel}</p>}
              </div>
            )}

            {(name === 'fotos0' || name === 'fotos1') && (() => {
              const k = name === 'fotos0' ? 0 : 1
              return (
                <div style={{ ['--pb' as string]: `${kb ? 160 + kbInset : 262}px` }} className="flex h-full flex-col px-4 pb-[var(--pb)] pt-16 transition-[padding] duration-300 ease-out md:px-12 md:pb-[256px] md:pt-20">
                  <div data-a style={{ ['--i' as string]: 0 }} className={`mx-auto mb-4 w-full max-w-6xl ${kb ? 'hidden' : ''}`}>
                    <p className={eyebrow}>{p.title}</p>
                    <h2 className={`${h2} mt-1.5 !text-[1.9rem] md:!text-[2.8rem]`}>{captions[k]}</h2>
                  </div>
                  <div style={{ ['--i' as string]: 0 }} className="es-tile relative mx-auto min-h-0 w-full max-w-6xl flex-1 overflow-hidden rounded-[28px] bg-white/5 md:hidden">
                    {photoPanels[k].map((g, j) => (
                      <div key={g.src} className={`absolute inset-0 transition-opacity duration-1000 ${j === tick % photoPanels[k].length ? 'opacity-100' : 'opacity-0'}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={g.src} alt={g.alt ?? ''} className={`h-full w-full object-cover ${j === tick % photoPanels[k].length ? 'es-kb' : ''}`} />
                      </div>
                    ))}
                    <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
                      {photoPanels[k].map((g, j) => <span key={g.src} className={`h-[5px] rounded-full bg-white transition-all duration-500 ${j === tick % photoPanels[k].length ? 'w-5 opacity-100' : 'w-[5px] opacity-50'}`} />)}
                    </div>
                  </div>
                  <div className="mx-auto hidden min-h-0 w-full max-w-6xl flex-1 gap-4 md:grid md:grid-cols-4 md:grid-rows-2">
                    {photoPanels[k].map((g, j) => (
                      <div key={g.src} style={{ ['--i' as string]: j }} className={`${card} ${tileCls[j] ?? ''}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={g.src} alt={g.alt ?? ''} className="h-full w-full object-cover" />
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}

            {name === 'info' && (
              <div className="relative h-full">
                {p.gallery[2] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.gallery[2].src} alt="" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-[.22] blur-2xl" />
                )}
                <div style={{ ['--pb' as string]: `${kb ? 150 + kbInset : 244}px` }} className="relative flex h-full items-center gap-4 px-5 pb-[var(--pb)] pt-14 transition-[padding] duration-300 ease-out md:hidden">
                  {kb ? (
                    <>
                      {p.flyer && (
                        <div className="flex h-full min-h-0 w-[36%] shrink-0 items-center justify-center">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={logo && !logoFailed ? logo : p.flyer} onError={() => setLogoFailed(true)} alt={`Logo de ${p.title}`} className="max-h-full max-w-full object-contain drop-shadow-[0_8px_18px_rgba(0,0,0,.55)]" />
                        </div>
                      )}
                      <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 text-[17px] font-semibold leading-tight">
                        <p>{dayLine}</p>
                        <p>{timeValue}</p>
                        {shortPlace && <p className="text-white/80">{shortPlace}</p>}
                      </div>
                    </>
                  ) : fr ? (
                    // Evento gratuito: datos a todo lo ancho (el flyer ya trae todo y en celular se ve diminuto)
                    <div className="flex w-full flex-col gap-4">
                      <div data-a style={{ ['--i' as string]: 0 }} className="[@media(max-height:740px)]:hidden">
                        <p className={eyebrow}>El evento</p>
                        <h2 className={`${h2} mt-1 !text-[1.9rem]`}>Qué te espera.</h2>
                      </div>
                      <dl data-a style={{ ['--i' as string]: 1 }} className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-white/[0.05] p-4 ring-1 ring-inset ring-white/10">
                        <div><dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Fecha</dt><dd className="mt-0.5 text-[15px] font-semibold leading-snug first-letter:uppercase">{dayLine}</dd></div>
                        {fr.raffle ? <div><dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Rifa</dt><dd className="mt-0.5 text-[15px] font-semibold leading-snug first-letter:uppercase">{fr.raffle}</dd></div> : <div />}
                        <div className="col-span-2"><dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">{timeLabel}</dt><dd className="mt-0.5 text-[15px] font-semibold leading-snug whitespace-pre-line">{timeValue.replace(/\. (?=[A-ZÁÉÍÓÚ])/g, '.\n')}</dd></div>
                        {p.location && <div className="col-span-2"><dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Lugar</dt><dd className="mt-0.5 text-[15px] font-semibold leading-snug">{p.location}{fr.mapsUrl && <a href={fr.mapsUrl} target="_blank" rel="noreferrer" className="ml-1.5 whitespace-nowrap font-normal text-[#ffd60a]">Ver mapa ›</a>}</dd></div>}
                        <div className="col-span-2"><dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">{toys ? 'Inscripción' : 'Reserva'}</dt><dd className="mt-0.5 text-[15px] font-semibold leading-snug text-[#ffd60a] first-letter:uppercase">{fr.entry}</dd></div>
                      </dl>
                      {!!fr.sponsors?.length && (
                        <div data-a style={{ ['--i' as string]: 2 }}>
                          <p className="mb-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Patrocinan</p>
                          <SponsorLogos list={fr.sponsors} h="h-10" row />
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div data-a style={{ ['--i' as string]: 0 }} className={`flex h-full min-h-0 shrink-0 items-center ${p.flyer ? 'w-[65%]' : 'hidden'}`}>
                        {p.flyer && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.flyer} alt={`Cartel de ${p.title}`} className="max-h-full max-w-full rounded-[20px] object-contain object-left shadow-2xl shadow-black/70" />
                        )}
                      </div>
                      <div data-a style={{ ['--i' as string]: 1 }} className="flex min-w-0 flex-1 flex-col justify-center gap-4">
                        <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Fecha</p><p className="text-[17px] font-semibold leading-tight">{dayLine}</p></div>
                        <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">{timeLabel}</p><p className="text-[17px] font-semibold leading-tight">{timeValue}</p></div>
                        {p.location && <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Lugar</p><p className="text-[15px] font-semibold leading-tight">{p.location}</p></div>}
                      </div>
                    </>
                  )}
                </div>
                <div className="es-scroll relative flex h-full items-center overflow-y-auto px-6 pb-[270px] pt-16 max-md:hidden md:px-12 md:pb-[256px]">
                  <div className={`mx-auto grid w-full items-center gap-8 ${p.flyer ? 'max-w-6xl md:grid-cols-[minmax(0,320px)_1fr] md:gap-14' : 'max-w-xl md:max-w-[380px]'}`}>
                    {p.flyer && (
                      <div data-a style={{ ['--i' as string]: 0 }} className="mx-auto w-full max-w-[190px] md:max-w-none">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.flyer} alt={`Cartel de ${p.title}`} className="max-h-[40dvh] w-full rounded-[26px] object-contain shadow-2xl shadow-black/60 md:max-h-[56dvh]" />
                      </div>
                    )}
                    <div className="space-y-5 md:space-y-3">
                      <div data-a style={{ ['--i' as string]: 1 }}>
                        <p className={eyebrow}>{fr || p.video ? 'El evento' : 'La carrera'}</p>
                        <h2 className={`${h2} mt-1.5 !text-[2rem] md:!text-[1.9rem]`}>Qué te espera.</h2>
                      </div>
                      {p.description && <p data-a style={{ ['--i' as string]: 2 }} className="max-w-xl whitespace-pre-line text-[16px] leading-relaxed text-white/70 md:text-[14px] md:leading-snug md:text-white/60">{p.description}</p>}
                      <dl data-a style={{ ['--i' as string]: 3 }} className="max-w-xl divide-y divide-white/10 border-y border-white/10 text-[16px] md:text-[13px]">
                        <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">Fecha</dt><dd className="text-right">{p.when.charAt(0).toUpperCase() + p.when.slice(1)}</dd></div>
                        <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">{timeLabel}</dt><dd className="text-right">{timeValue}</dd></div>
                        {p.location && <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">Lugar</dt><dd className="text-right">{p.location}{fr?.mapsUrl && <> · <a href={fr.mapsUrl} target="_blank" rel="noreferrer" className="text-[#ffd60a]">Ver mapa</a></>}</dd></div>}
                        {fr && <>
                          <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">{toys ? 'Inscripción' : 'Reserva'}</dt><dd className="text-right font-semibold text-[#ffd60a] first-letter:uppercase">{fr.entry}</dd></div>
                          {toys && <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">De regalo</dt><dd className="text-right">Gorro de Navidad</dd></div>}
                          {fr.raffle && <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">Rifa</dt><dd className="text-right first-letter:uppercase">{fr.raffle}</dd></div>}
                          {fr.capacity && <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">Cupo</dt><dd className="text-right">{fr.capacity} participantes</dd></div>}
                          {fr.contact && <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">Contacto</dt><dd className="text-right">{fr.contact}</dd></div>}
                        </>}
                        {!fr && racePkgs.map(pk => <div key={pk.name} className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">{p.video ? 'Boleto' : 'Inscripción'} {pk.name}</dt><dd className="text-right font-semibold text-[#ffd60a]">{pk.label}</dd></div>)}
                        {donPkgs.length > 0 && <div className="flex justify-between gap-6 py-2.5 md:py-1.5"><dt className="text-white/50">Donación</dt><dd className="text-right font-semibold text-[#ffd60a]">desde {money(Math.min(...donPkgs.map(o => o.price)))}</dd></div>}
                      </dl>
                      {!!fr?.sponsors?.length && (
                        <div data-a style={{ ['--i' as string]: 4 }} className="max-w-xl">
                          <p className="mb-2.5 text-[13px] text-white/50">Patrocinan</p>
                          <div className="[&>div]:justify-start"><SponsorLogos list={fr.sponsors} h="h-12" /></div>
                        </div>
                      )}
                      {!fr && !!racePkgs[0]?.includes?.length && (
                        <ul data-a style={{ ['--i' as string]: 4 }} className="grid max-w-xl gap-x-6 gap-y-1.5 text-[15px] text-white/75 sm:grid-cols-2">
                          {racePkgs[0].includes.map(it => <li key={it} className="flex gap-2"><span className="text-[#ffd60a]">✓</span>{it}</li>)}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {name === 'cierre' && (() => {
              const photo = p.gallery.length ? p.gallery[(panels.length * 2 + 1) % p.gallery.length] : null
              return (
                <div className={`grid h-full md:grid-cols-[1fr_minmax(0,560px)] md:grid-rows-1 lg:grid-cols-[1.15fr_minmax(0,620px)] ${kb ? 'grid-rows-[0px_1fr]' : 'grid-rows-[calc(var(--vh)*24)_1fr]'}`}>
                  <div className="relative overflow-hidden">
                    {photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo.src} alt={photo.alt ?? ''} className="es-kb absolute inset-0 h-full w-full object-cover max-md:object-[center_22%]" />
                    )}
                    <div className={`absolute inset-0 bg-gradient-to-t from-[#070907] via-transparent to-transparent md:bg-gradient-to-l md:from-[#070907] md:via-transparent md:to-transparent ${p.video ? 'hidden' : ''}`} />
                    <h2 className="absolute bottom-2 left-6 text-[1.9rem] font-semibold leading-[1.2] tracking-[-0.035em] md:hidden">{done ? (toys ? 'Ya estás registrado.' : 'Ya tienes tu lugar.') : mode === 'donate' ? 'Gracias por ayudar.' : 'Último paso.'}</h2>
                  </div>
                  <div data-nonav style={kb ? { paddingBottom: kbInset + 12 } : undefined} className="es-scroll flex min-h-0 overflow-y-auto px-6 pb-3 pt-2 md:px-14 md:pb-20 md:pt-12">
                    <div className="m-auto w-full max-w-[420px] space-y-5 max-md:space-y-2 md:max-w-[380px] md:space-y-3">
                      <div data-a style={{ ['--i' as string]: 0 }} className="space-y-4 md:space-y-0">
                        <div className="hidden">{bars(last)}<span className="text-[12px] font-medium tabular-nums text-white/50">{panels.length}/{panels.length}</span></div>
                        <div>
                          <h2 className="text-[2.2rem] font-semibold leading-[1.05] tracking-[-0.035em] max-md:hidden md:text-[1.9rem]">{done ? (toys ? 'Ya estás registrado.' : 'Ya tienes tu lugar.') : mode === 'donate' ? 'Gracias por ayudar.' : 'Último paso.'}</h2>
                          <p className="mt-1 text-[14px] leading-snug text-white/60 max-md:hidden">{fr ? (done ? (toys ? 'Guarda tu folio: es tu boleto para la rifa.' : 'Guarda tu folio: es tu pase de entrada.') : 'Confirma tus datos y obtén tu folio.') : mode === 'donate' ? 'Revisa tu aporte y completa el pago.' : total > 0 ? 'Estás a nada de tener tu lugar.' : 'Un par de datos más y apartas tu lugar.'}</p>
                        </div>
                      </div>
                      {p.closed || (fr && fullNow && !done) ? <p className="rounded-2xl bg-white/10 p-4 text-center font-medium">{closedLabel}.</p> : fr ? freeClose : (
                        <div data-a style={{ ['--i' as string]: 1 }} className="space-y-3 max-md:space-y-2 md:space-y-2 md:[&_input]:h-11 md:[&_input]:rounded-full md:[&_input]:text-[15px]">
                          {extraTasks.filter(t => t !== 'talla').map(t => <div key={t}><p className="mb-1.5 px-1 text-[13px] text-white/50">{cfg[t].q}</p>{cfg[t].input}{showErr && errs[t] && <p className="mt-1.5 px-1 text-[13px] text-[#ff9f0a]">{errs[t]}</p>}</div>)}
                          {mode === 'run' && extraTasks.includes('talla') && (
                            <div><p className="mb-1.5 px-1 text-[13px] text-white/50">Talla de playera</p>{sizesRow()}</div>
                          )}
                          {mode === 'run' && (<>
                            {donPkgs.length > 0 && (
                              <div>
                                <button type="button" onClick={() => setExtraOpen(o => !o)} aria-expanded={extraOpen} className="flex w-full items-center justify-between rounded-2xl bg-white/[0.05] px-4 py-3.5 text-left text-[15px] max-md:py-3 md:rounded-full md:py-2.5 md:text-[14px] ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.08]">
                                  <span>{extraAmount > 0 ? <>Donación extra <b className="font-semibold text-[#ffd60a]">{money(extraAmount)}</b></> : <>Suma una donación <span className="text-white/45">· opcional</span></>}</span>
                                  <span aria-hidden className={`text-lg text-white/60 transition-transform duration-300 ${extraOpen ? 'rotate-45' : ''}`}>+</span>
                                </button>
                                <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${extraOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                                  <div className="overflow-hidden">
                                    <div className="space-y-2 pt-2" {...(!extraOpen ? { inert: true } : {})}>
                                      <div className="es-scroll flex gap-2 overflow-x-auto md:flex-wrap">
                                        <button type="button" onClick={() => setExtraSel(0)} className={chip(extraSel === 0)}>Sin extra</button>
                                        {donPkgs.map(o => <button type="button" key={o.name} onClick={() => setExtraSel(o.price)} className={chip(extraSel === o.price)}>+{o.label}</button>)}
                                        <button type="button" onClick={() => setExtraSel(-1)} className={chip(extraSel === -1)}>Otro monto</button>
                                      </div>
                                      {extraSel === -1 && <input value={extraCustom} onChange={e => setExtraCustom(e.target.value.replace(/\D/g, '').slice(0, 5))} inputMode="numeric" placeholder="Monto en pesos" className={FIELD} />}
                                      {extraErr && <p className="text-[13px] text-[#ff9f0a]">{extraErr}</p>}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}
                            <label className="block"><span className="mb-1.5 block px-1 text-[13px] text-white/50 max-md:mb-1">Fecha de nacimiento</span><input value={birthText} onChange={onBirth} inputMode="numeric" placeholder="dd/mm/aaaa" autoComplete="bday" className={`${FIELD} max-md:h-12`} />{showErr && !form.birth_date && <p className="mt-1.5 px-1 text-[13px] text-[#ff9f0a]">Escribe tu fecha de nacimiento completa</p>}</label>
                            <div>
                              <button type="button" onClick={() => setEmergencyOpen(o => !o)} aria-expanded={emergencyOpen} className="flex w-full items-center justify-between rounded-2xl bg-white/[0.05] px-4 py-3.5 text-left text-[15px] max-md:py-3 md:rounded-full md:py-2.5 md:text-[14px] ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.08]">
                                <span>Contacto de emergencia <span className="text-white/45">· opcional</span></span>
                                <span aria-hidden className={`text-lg text-white/60 transition-transform duration-300 ${emergencyOpen ? 'rotate-45' : ''}`}>+</span>
                              </button>
                              <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${emergencyOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                                <div className="overflow-hidden">
                                  <div className="space-y-2 pt-2" {...(!emergencyOpen ? { inert: true } : {})}>
                                    <input value={form.emergency_name} onChange={set('emergency_name')} placeholder="Nombre del contacto" className={FIELD} />
                                    <input value={form.emergency_phone} onChange={e => setForm(f => ({ ...f, emergency_phone: formatMxPhone(e.target.value) }))} type="tel" inputMode="tel" placeholder="Teléfono del contacto" className={FIELD} />
                                  </div>
                                </div>
                              </div>
                            </div>
                          </>)}
                          <div className="divide-y divide-white/10 rounded-2xl bg-white/[0.05] px-4 text-[15px] max-md:text-[14px] md:text-[13px] ring-1 ring-inset ring-white/10">
                            <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">{mode === 'donate' ? 'Donante' : p.video ? 'Asistente' : 'Corredor'}</span><b className="font-medium">{form.full_name || '—'}</b></div>
                            <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">WhatsApp</span><span>{form.phone || '—'}</span></div>
                            <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">Correo</span><span className="truncate">{form.email || '—'}</span></div>
                            {mode === 'run' && form.birth_date && <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">Nacimiento</span><span>{form.birth_date.split('-').reverse().join('/')}</span></div>}
                            {mode === 'run' && form.emergency_name && <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">Emergencia</span><span className="truncate">{form.emergency_name}{form.emergency_phone ? ` · ${form.emergency_phone}` : ''}</span></div>}
                            {mode === 'run'
                              ? <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">{p.video ? 'Boleto' : 'Inscripción'} {chosen?.name}</span><span>{chosen ? (chosen.price > 0 ? moneyC(chosen.price) : 'Gratis') : '—'}</span></div>
                              : <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">Aporte {donPkg ? donPkg.name : ''}</span><span>{donAmount ? moneyC(donAmount) : '—'}</span></div>}
                            {mode === 'run' && extraAmount > 0 && <div className="flex justify-between gap-4 py-3 max-md:py-1 md:py-1.5"><span className="text-white/55">Donación extra</span><span>{moneyC(extraAmount)}</span></div>}
                            <div className="flex items-baseline justify-between gap-4 py-4 text-xl max-md:py-2 md:py-2 md:text-lg"><span className="font-semibold">Total</span><b className="font-semibold text-[#ffd60a]">{total > 0 ? moneyC(total) : 'Gratis'}</b></div>
                          </div>
                          {payErr && <p className="px-1 text-[13px] text-[#ff9f0a]">{payErr}</p>}
                          <button type="button" disabled={busy} onClick={pay} className={`${primary} md:!h-11 md:!text-[15px]`}>{busy ? (total > 0 ? 'Abriendo pago…' : 'Inscribiendo…') : total > 0 ? `${mode === 'donate' ? 'Donar' : 'Pagar'} ${moneyC(total)}` : 'Inscribirme'}</button>
                          {p.cancelado && <p className="px-1 text-center text-[13px] text-white/50">El pago anterior no se completó. Puedes intentarlo de nuevo.</p>}
                          <button type="button" onClick={() => go(idx - 1)} className="mx-auto block pt-1 text-[15px] md:pt-0 md:text-[13px] text-white/55 transition hover:text-white">‹ Atrás</button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}

            {dock(name)}
          </section>
        )
      })}

      {/* Progreso del recorrido: visible siempre, con o sin teclado, en todos los paneles */}
      <div className={`pointer-events-none absolute inset-x-5 top-2.5 z-20 flex items-center gap-3 md:inset-x-8`} role="progressbar" aria-valuemin={1} aria-valuemax={panels.length} aria-valuenow={idx + 1}>
        {bars(idx)}<span className="text-[12px] font-medium tabular-nums text-white/70">{idx + 1}/{panels.length}</span>
      </div>
      <div className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-5 pb-4 pt-7 md:px-8`}>
        <span className="rounded-full bg-black/30 px-3 py-1.5 text-[13px] font-semibold tracking-tight text-white/90 ring-1 ring-white/10 backdrop-blur-xl">{p.title}</span>
      </div>
      {p.video && (
        <button type="button" data-nonav onClick={entered ? toggleMute : enter} aria-label={muted ? 'Activar sonido' : 'Silenciar'} aria-pressed={!muted}
          className="absolute right-4 top-9 z-30 grid h-10 w-10 place-items-center rounded-full bg-black/40 text-white ring-1 ring-white/20 backdrop-blur-xl transition active:scale-95 md:right-8">
          {!entered && <span aria-hidden className="absolute inset-0 animate-ping rounded-full ring-2 ring-white/60" />}
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor" />
            {entered && muted ? <path d="m16 9 5 6m0-6-5 6" /> : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></>}
          </svg>
        </button>
      )}
      {/* Marcas a los lados de la barra inferior, con acceso directo: QuickTurno a la izquierda y Pacífico a la derecha */}
      <div className={`pointer-events-none absolute inset-x-0 bottom-5 z-10 flex h-12 items-center justify-between px-3 md:px-6 ${kb || idx === last ? 'max-md:hidden' : ''} ${kb ? 'hidden' : ''}`}>
        <a href="https://www.quickturno.app" target="_blank" rel="noopener noreferrer" aria-label="QuickTurno" className="pointer-events-auto flex h-12 items-center rounded-full px-2 opacity-60 transition hover:opacity-100 active:scale-95">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logotrans.svg" alt="" className="-ml-2 h-14 w-auto brightness-0 invert" />
        </a>
        <a href="https://www.somospacifico.tech" target="_blank" rel="noopener noreferrer" aria-label="Pacífico" className="pointer-events-auto flex h-12 items-center rounded-full px-3 opacity-70 transition hover:opacity-100 active:scale-95">
          {/* En celular solo la hoja: el nombre completo choca con los puntos de navegación */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/pacifico-mark.png" alt="" className="h-7 w-auto md:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/pacifico-logo.png" alt="" className="hidden h-6 w-auto md:block" />
        </a>
      </div>
      <nav aria-label="Paneles" className={`absolute bottom-5 ${kb ? 'hidden' : idx === last ? 'max-md:hidden' : ''} left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/35 p-1.5 ring-1 ring-white/15 backdrop-blur-xl`}>
        <button onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Anterior" className="grid h-9 w-9 place-items-center rounded-full text-lg text-white/80 transition hover:bg-white/15 disabled:opacity-25">‹</button>
        <div className="flex items-center gap-1.5 px-1">
          {panels.map((n, i) => <button key={n} onClick={() => go(i)} aria-label={`Panel ${i + 1}`} className={`h-[7px] rounded-full transition-all duration-500 ${i === idx ? 'w-6 bg-white' : 'w-[7px] bg-white/35 hover:bg-white/55'}`} />)}
        </div>
        <button onClick={() => go(idx + 1)} disabled={idx === last} aria-label="Siguiente" className="grid h-9 w-9 place-items-center rounded-full text-lg text-white/80 transition hover:bg-white/15 disabled:opacity-25">›</button>
      </nav>
    </div>
  )
}

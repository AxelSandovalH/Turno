'use client'

import { useState } from 'react'

const field = 'w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-[17px] text-zinc-900 outline-none focus:border-[#b3122e] focus:ring-2 focus:ring-[#b3122e]/30'

interface Done { folio: string; firstName: string; whatsapp: boolean }

export function RegistroForm({ slug, spotsLeft }: { slug: string; spotsLeft: number | null }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [party, setParty] = useState(1)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [full, setFull] = useState(false)
  const [done, setDone] = useState<Done | null>(null)

  const digits = phone.replace(/\D/g, '')
  const maxParty = Math.min(5, spotsLeft ?? 5)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (name.trim().split(/\s+/).length < 2) return setError('Escribe tu nombre completo (nombre y apellido)')
    if (digits.length !== 10) return setError('Tu WhatsApp debe tener 10 dígitos')
    setBusy(true)
    try {
      const res = await fetch('/api/events/free-register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, full_name: name, phone: digits, party_size: party, whatsapp_consent: consent }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setError(j.error ?? 'No se pudo registrar'); if (j.full) setFull(true); return }
      setDone(j)
    } catch {
      setError('Sin conexión. Intenta de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="space-y-4 rounded-2xl bg-white p-6 text-center text-zinc-900">
        <p className="text-3xl">🎉</p>
        <h2 className="text-2xl font-bold">¡Listo, {done.firstName}!</h2>
        <p className="text-sm text-zinc-600">Tu folio (y boleto para la rifa) es:</p>
        <p className="text-4xl font-extrabold tracking-wider text-[#b3122e]">{done.folio}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/events/qr?code=${encodeURIComponent(done.folio)}`} alt={`QR del folio ${done.folio}`} className="mx-auto h-48 w-48" />
        <p className="text-sm text-zinc-600">
          {done.whatsapp ? 'Te lo enviamos también por WhatsApp. ' : ''}Toma captura de esta pantalla y preséntala el día del evento. No olvides tu juguete 🧸
        </p>
      </div>
    )
  }

  if (full) return <p className="rounded-2xl bg-white p-6 text-center text-lg font-semibold text-[#b3122e]">Cupo lleno 🎅</p>

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-5 text-zinc-900">
      <h2 className="text-xl font-bold">Regístrate gratis</h2>
      {spotsLeft != null && spotsLeft <= 50 && <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-800">Quedan {spotsLeft} lugares</p>}

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Nombre completo</span>
        <input className={field} value={name} onChange={e => setName(e.target.value)} autoComplete="name" required maxLength={120} />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium">WhatsApp (10 dígitos)</span>
        <input className={field} value={phone} onChange={e => setPhone(e.target.value.replace(/[^\d\s-]/g, ''))} inputMode="numeric" autoComplete="tel-national" placeholder="314 123 4567" required maxLength={14} />
        {digits.length > 0 && digits.length !== 10 && <span className="mt-1 block text-xs text-[#b3122e]">{digits.length}/10 dígitos</span>}
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium">¿Cuántas personas van juntas? (contándote)</span>
        <select className={field} value={party} onChange={e => setParty(Number(e.target.value))}>
          {Array.from({ length: maxParty }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} {n === 1 ? 'persona' : 'personas'}</option>)}
        </select>
      </label>

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#b3122e]" />
        <span>Acepto recibir mensajes por WhatsApp sobre este evento (mi folio y recordatorios).</span>
      </label>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-[#b3122e]">{error}</p>}

      <button disabled={busy} className="w-full rounded-xl bg-[#b3122e] py-3.5 text-[17px] font-bold text-white disabled:opacity-60">
        {busy ? 'Registrando…' : 'Obtener mi folio'}
      </button>
      <p className="text-center text-xs text-zinc-500">Solo usamos tu nombre y WhatsApp para este evento.</p>
    </form>
  )
}

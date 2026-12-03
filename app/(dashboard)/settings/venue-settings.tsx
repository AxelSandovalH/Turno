'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import type { VenueSettings } from '@/lib/venue/settings'

const DAYS = [['1', 'Lunes'], ['2', 'Martes'], ['3', 'Miércoles'], ['4', 'Jueves'], ['5', 'Viernes'], ['6', 'Sábado'], ['0', 'Domingo']] as const
const field = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500/40'
const label = 'mb-1 block text-xs font-medium text-muted-foreground'

/** Horarios por noche, reglas de reserva y datos públicos que consume el sitio del venue. */
export function VenueSettingsForm({ initial, slug }: { initial: VenueSettings; slug: string }) {
  const [nights, setNights] = useState<Record<string, { on: boolean; open: string; close: string; last_seating: string }>>(() =>
    Object.fromEntries(DAYS.map(([k]) => {
      const n = initial.nights[k]
      return [k, { on: !!n, open: n?.open ?? '19:00', close: n?.close ?? '02:00', last_seating: n?.last_seating ?? '' }]
    })))
  const [r, setR] = useState({
    slot_minutes: String(initial.slot_minutes), max_party: String(initial.max_party), booking_days: String(initial.booking_days),
    hold_minutes: String(initial.hold_minutes), auto_confirm: initial.auto_confirm, code_prefix: initial.code_prefix,
    allowed_origins: initial.allowed_origins.join('\n'),
  })
  const p0 = initial.public
  const [p, setP] = useState({
    tagline: p0.tagline ?? '', tagline_en: p0.tagline_en ?? '', whatsapp: p0.whatsapp ?? '', instagram: p0.instagram ?? '', maps_url: p0.maps_url ?? '',
    dress_code: p0.dress_code ?? '', dress_code_en: p0.dress_code_en ?? '',
    policies: (p0.policies ?? []).join('\n'), policies_en: (p0.policies_en ?? []).join('\n'),
    latitude: p0.latitude != null ? String(p0.latitude) : '', longitude: p0.longitude != null ? String(p0.longitude) : '',
  })
  const [saving, setSaving] = useState(false)
  const num = (k: keyof typeof r) => (e: { target: { value: string } }) => setR({ ...r, [k]: e.target.value.replace(/\D/g, '') })
  const txt = (k: keyof typeof p) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value })

  async function save() {
    setSaving(true)
    const body = {
      nights: Object.fromEntries(Object.entries(nights).filter(([, n]) => n.on).map(([k, n]) => [k, { open: n.open, close: n.close, ...(n.last_seating ? { last_seating: n.last_seating } : {}) }])),
      ...r, allowed_origins: r.allowed_origins.split('\n').map(s => s.trim().replace(/\/$/, '')).filter(Boolean),
      public: { ...p, policies: p.policies.split('\n'), policies_en: p.policies_en.split('\n'), latitude: Number(p.latitude) || undefined, longitude: Number(p.longitude) || undefined },
    }
    const res = await fetch('/api/venue/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) { toast.error(data.error ?? 'No se pudo guardar'); return }
    toast.success('Listo. Tu sitio ya usa la nueva configuración')
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-xl border p-5">
        <div>
          <h2 className="text-sm font-semibold">Noches de la semana</h2>
          <p className="text-xs text-muted-foreground">Horas después de medianoche (01:00, 02:00) cuentan como parte de la misma noche. La última llegada es la hora más tarde que se puede reservar.</p>
        </div>
        <div className="space-y-2">
          {DAYS.map(([k, name]) => {
            const n = nights[k]
            const upd = (patch: Partial<typeof n>) => setNights(s => ({ ...s, [k]: { ...s[k], ...patch } }))
            return (
              <div key={k} className={`grid grid-cols-[120px_1fr] items-center gap-3 sm:grid-cols-[120px_repeat(3,minmax(0,140px))] ${!n.on ? 'opacity-60' : ''}`}>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={n.on} onChange={e => upd({ on: e.target.checked })} />{name}</label>
                {n.on ? (
                  <>
                    <div><span className="text-[11px] text-muted-foreground">Abre</span><input type="time" className={field} value={n.open} onChange={e => upd({ open: e.target.value })} /></div>
                    <div><span className="text-[11px] text-muted-foreground">Cierra</span><input type="time" className={field} value={n.close} onChange={e => upd({ close: e.target.value })} /></div>
                    <div><span className="text-[11px] text-muted-foreground">Última llegada</span><input type="time" className={field} value={n.last_seating} onChange={e => upd({ last_seating: e.target.value })} /></div>
                  </>
                ) : <span className="text-sm text-muted-foreground">Cerrado</span>}
              </div>
            )
          })}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border p-5">
        <h2 className="text-sm font-semibold">Reglas de reserva</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label className={label}>Horarios de llegada cada (min)</label><input inputMode="numeric" className={field} value={r.slot_minutes} onChange={num('slot_minutes')} /></div>
          <div><label className={label}>Máximo de personas en línea</label><input inputMode="numeric" className={field} value={r.max_party} onChange={num('max_party')} /></div>
          <div><label className={label}>Reservar hasta (días adelante)</label><input inputMode="numeric" className={field} value={r.booking_days} onChange={num('booking_days')} /></div>
          <div><label className={label}>Tolerancia de llegada (min)</label><input inputMode="numeric" className={field} value={r.hold_minutes} onChange={num('hold_minutes')} /></div>
          <div><label className={label}>Prefijo del código</label><input className={field} value={r.code_prefix} maxLength={4} onChange={e => setR({ ...r, code_prefix: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} /></div>
          <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={r.auto_confirm} onChange={e => setR({ ...r, auto_confirm: e.target.checked })} />Confirmar sola si hay mesa</label>
        </div>
        <div>
          <label className={label}>Sitios que pueden mostrar tus reservas (uno por línea)</label>
          <textarea className={field} rows={3} value={r.allowed_origins} onChange={e => setR({ ...r, allowed_origins: e.target.value })} placeholder="https://www.tusitio.com" />
          <p className="mt-1 text-[11px] text-muted-foreground">Slug de tu negocio para la API pública: <code>{slug}</code></p>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border p-5">
        <div>
          <h2 className="text-sm font-semibold">Datos públicos de tu sitio</h2>
          <p className="text-xs text-muted-foreground">Lo que tu sitio muestra junto al motor de reservas.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={label}>Frase</label><input className={field} value={p.tagline} onChange={txt('tagline')} /></div>
          <div><label className={label}>Frase en inglés</label><input className={field} value={p.tagline_en} onChange={txt('tagline_en')} /></div>
          <div><label className={label}>WhatsApp (con lada, solo números)</label><input inputMode="tel" className={field} value={p.whatsapp} onChange={txt('whatsapp')} placeholder="523310074489" /></div>
          <div><label className={label}>Instagram (sin @)</label><input className={field} value={p.instagram} onChange={txt('instagram')} /></div>
          <div className="sm:col-span-2"><label className={label}>Liga de Google Maps</label><input className={field} value={p.maps_url} onChange={txt('maps_url')} placeholder="https://maps.google.com/…" /></div>
          <div><label className={label}>Latitud</label><input inputMode="decimal" className={field} value={p.latitude} onChange={txt('latitude')} /></div>
          <div><label className={label}>Longitud</label><input inputMode="decimal" className={field} value={p.longitude} onChange={txt('longitude')} /></div>
          <div><label className={label}>Código de vestimenta</label><input className={field} value={p.dress_code} onChange={txt('dress_code')} /></div>
          <div><label className={label}>Código de vestimenta en inglés</label><input className={field} value={p.dress_code_en} onChange={txt('dress_code_en')} /></div>
          <div><label className={label}>Políticas (una por línea)</label><textarea className={field} rows={4} value={p.policies} onChange={txt('policies')} /></div>
          <div><label className={label}>Políticas en inglés</label><textarea className={field} rows={4} value={p.policies_en} onChange={txt('policies_en')} /></div>
        </div>
      </section>

      <button onClick={save} disabled={saving} className="rounded-lg bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar configuración del lugar'}</button>
    </div>
  )
}

'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight, Plus, Search, MessageCircle, X } from 'lucide-react'

export interface Reservation {
  id: string; code: string; status: string; service_date: string; arrival_time: string; party_size: number
  customer_name: string; customer_phone: string; customer_email: string | null; occasion: string | null; notes: string | null
  internal_notes: string | null; lang: string; source: string; zone_id: string | null; table_id: string | null; seated_at: string | null; created_at: string
}
interface Zone { id: string; name: string }
interface Table { id: string; name: string; zone_id: string; min_guests: number; max_guests: number; min_spend: number }

const STATUS: Record<string, { label: string; cls: string }> = {
  pending:   { label: 'Por confirmar', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  confirmed: { label: 'Confirmada',    cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
  waitlist:  { label: 'Lista de espera', cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  seated:    { label: 'Sentada',       cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  completed: { label: 'Completada',    cls: 'bg-muted text-muted-foreground' },
  no_show:   { label: 'No llegó',      cls: 'bg-red-500/15 text-red-600 dark:text-red-400' },
  cancelled: { label: 'Cancelada',     cls: 'bg-muted text-muted-foreground line-through' },
}
const OCCASION: Record<string, string> = { birthday: 'Cumpleaños', anniversary: 'Aniversario', business: 'Negocios', celebration: 'Celebración' }
const SOURCE: Record<string, string> = { web: 'Web', whatsapp: 'WhatsApp', phone: 'Teléfono', walk_in: 'Walk-in', manual: 'Manual' }
const OPEN = ['pending', 'confirmed', 'waitlist', 'seated']
const HOLDING = ['pending', 'confirmed', 'seated', 'completed']

const field = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500/40'
const label = 'mb-1 block text-xs font-medium text-muted-foreground'
const btn = 'rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-40'

const shift = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const longDate = (d: string) => new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
const waLink = (p: string) => `https://wa.me/${p.length === 10 ? `52${p}` : p}`
const money = (n: number) => `$${n.toLocaleString('es-MX')}`

export function ReservasClient({ date, today, reservations, zones, tables, night, event, slots, holdMinutes }: {
  date: string; today: string; reservations: Reservation[]; zones: Zone[]; tables: Table[]
  night: { open: string; close: string } | null
  event: { title: string; genre: string | null; lineup: { name: string; time?: string }[] } | null
  slots: string[]; holdMinutes: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'open' | 'waitlist' | 'all' | 'closed'>('open')
  const [busy, setBusy] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [openRow, setOpenRow] = useState<string | null>(null)

  const go = (d: string) => start(() => router.push(`/reservas?fecha=${d}`))
  const zoneName = (id: string | null) => zones.find(z => z.id === id)?.name ?? null
  const tableName = (id: string | null) => tables.find(t => t.id === id)?.name ?? null

  const takenBy = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of reservations) if (r.table_id && HOLDING.includes(r.status)) m.set(r.table_id, r.id)
    return m
  }, [reservations])

  const stats = useMemo(() => {
    const active = reservations.filter(r => HOLDING.includes(r.status))
    return {
      count: active.length,
      guests: active.reduce((a, r) => a + r.party_size, 0),
      seated: reservations.filter(r => r.status === 'seated').reduce((a, r) => a + r.party_size, 0),
      tables: takenBy.size,
      waitlist: reservations.filter(r => r.status === 'waitlist').length,
    }
  }, [reservations, takenBy])

  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    return reservations.filter(r => {
      if (term && !`${r.customer_name} ${r.code} ${r.customer_phone}`.toLowerCase().includes(term)) return false
      if (filter === 'open') return OPEN.includes(r.status)
      if (filter === 'waitlist') return r.status === 'waitlist'
      if (filter === 'closed') return !OPEN.includes(r.status)
      return true
    })
  }, [reservations, q, filter])

  async function act(id: string, body: Record<string, unknown>, ok: string) {
    setBusy(id)
    const res = await fetch('/api/venue/reservations', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...body }) })
    const data = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) { toast.error(data.error ?? 'No se pudo guardar'); return false }
    toast.success(data.note ?? ok)
    router.refresh()
    return true
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{date === today ? 'Esta noche' : 'Noche del'}</p>
          <h1 className="text-2xl font-bold tracking-tight first-letter:uppercase">{longDate(date)}</h1>
          <p className="text-sm text-muted-foreground">
            {night ? `Abre ${night.open} · cierra ${night.close} · tolerancia ${holdMinutes} min` : 'Cerrado esta noche (puedes capturar reservas especiales)'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="rounded-lg border p-2 hover:bg-muted" onClick={() => go(shift(date, -1))} aria-label="Noche anterior"><ChevronLeft className="h-4 w-4" /></button>
          <input type="date" className="rounded-lg border bg-background px-3 py-2 text-sm" value={date} onChange={e => e.target.value && go(e.target.value)} />
          <button className="rounded-lg border p-2 hover:bg-muted" onClick={() => go(shift(date, 1))} aria-label="Noche siguiente"><ChevronRight className="h-4 w-4" /></button>
          {date !== today && <button className="rounded-lg border px-3 py-2 text-sm hover:bg-muted" onClick={() => go(today)}>Hoy</button>}
          <button className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white" onClick={() => setShowNew(s => !s)}>
            <Plus className="h-4 w-4" /> Nueva reserva
          </button>
        </div>
      </div>

      {event && (
        <div className="rounded-xl border bg-gradient-to-r from-violet-500/10 to-transparent p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">En cartelera</p>
          <p className="font-semibold">{event.title}{event.genre ? <span className="font-normal text-muted-foreground"> · {event.genre}</span> : null}</p>
          {event.lineup.length > 0 && <p className="text-sm text-muted-foreground">{event.lineup.map(l => `${l.name}${l.time ? ` ${l.time}` : ''}`).join(' · ')}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['Reservas', stats.count],
          ['Personas', stats.guests],
          ['Sentadas', `${stats.seated} pax`],
          ['Mesas', `${stats.tables}/${tables.length}`],
          ['En espera', stats.waitlist],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-xl border p-4">
            <p className="text-xs text-muted-foreground">{k}</p>
            <p className="text-2xl font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      {showNew && <NewReservation date={date} slots={slots} zones={zones} onDone={() => { setShowNew(false); router.refresh() }} onClose={() => setShowNew(false)} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input className={`${field} pl-9`} placeholder="Buscar por nombre, código o teléfono" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="flex rounded-lg border p-0.5 text-xs">
          {([['open', 'Abiertas'], ['waitlist', 'En espera'], ['closed', 'Cerradas'], ['all', 'Todas']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded-md px-3 py-1.5 ${filter === k ? 'bg-muted font-semibold' : 'text-muted-foreground'}`}>{l}</button>
          ))}
        </div>
      </div>

      <div className={`overflow-hidden rounded-xl border ${pending ? 'opacity-60' : ''}`}>
        {list.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">{reservations.length ? 'Nada con ese filtro.' : 'Aún no hay reservas para esta noche.'}</p>}
        {list.map(r => {
          const st = STATUS[r.status] ?? STATUS.pending
          const fits = tables.filter(t => t.max_guests >= r.party_size && (!takenBy.has(t.id) || takenBy.get(t.id) === r.id))
          const isOpen = openRow === r.id
          return (
            <div key={r.id} className="border-b last:border-b-0">
              <div className="grid grid-cols-[56px_1fr] items-center gap-3 px-4 py-3 xl:grid-cols-[56px_minmax(180px,1.4fr)_70px_minmax(150px,1fr)_120px_auto]">
                <div className="text-lg font-semibold tabular-nums">{r.arrival_time}</div>
                <button className="min-w-0 text-left" onClick={() => setOpenRow(isOpen ? null : r.id)}>
                  <p className="truncate font-medium">{r.customer_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {r.code} · {SOURCE[r.source] ?? r.source}{r.occasion ? ` · ✨ ${OCCASION[r.occasion] ?? r.occasion}` : ''}{r.notes ? ' · 📝' : ''}{r.lang === 'en' ? ' · EN' : ''}
                  </p>
                </button>
                <div className="text-sm tabular-nums xl:text-center"><span className="font-semibold">{r.party_size}</span> pax</div>
                <div>
                  <select
                    className="w-full rounded-lg border bg-background px-2 py-1.5 text-sm"
                    value={r.table_id ?? ''}
                    disabled={busy === r.id || ['completed', 'no_show', 'cancelled'].includes(r.status)}
                    onChange={e => act(r.id, { action: 'assign', table_id: e.target.value || null }, e.target.value ? `Mesa ${tableName(e.target.value)} asignada` : 'Mesa liberada')}
                  >
                    <option value="">{r.table_id ? 'Quitar mesa' : 'Sin mesa'}</option>
                    {zones.map(z => {
                      const opts = fits.filter(t => t.zone_id === z.id)
                      if (!opts.length) return null
                      return (
                        <optgroup key={z.id} label={z.name}>
                          {opts.map(t => <option key={t.id} value={t.id}>{t.name} · {t.min_guests}–{t.max_guests} pax{t.min_spend ? ` · mín ${money(t.min_spend)}` : ''}</option>)}
                        </optgroup>
                      )
                    })}
                  </select>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{zoneName(r.zone_id) ?? 'Sin zona'}</p>
                </div>
                <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
                <div className="col-span-2 flex flex-wrap gap-1.5 xl:col-span-1 xl:justify-end">
                  {(r.status === 'pending' || r.status === 'waitlist') && r.table_id && <button className={btn} disabled={busy === r.id} onClick={() => act(r.id, { action: 'confirm' }, 'Confirmada')}>Confirmar</button>}
                  {['pending', 'confirmed'].includes(r.status) && <button className={`${btn} border-emerald-500/50 text-emerald-600 dark:text-emerald-400`} disabled={busy === r.id} onClick={() => act(r.id, { action: 'seat' }, `${r.customer_name.split(' ')[0]} ya está en su mesa`)}>Sentar</button>}
                  {r.status === 'seated' && <button className={btn} disabled={busy === r.id} onClick={() => act(r.id, { action: 'complete' }, 'Mesa cerrada')}>Completar</button>}
                  {['pending', 'confirmed'].includes(r.status) && <button className={btn} disabled={busy === r.id} onClick={() => act(r.id, { action: 'no_show' }, 'Marcada como no llegó')}>No llegó</button>}
                  {OPEN.includes(r.status) && <button className={`${btn} text-red-500`} disabled={busy === r.id} onClick={() => confirm(`¿Cancelar la reserva de ${r.customer_name}?`) && act(r.id, { action: 'cancel' }, 'Reserva cancelada')}>Cancelar</button>}
                  {!OPEN.includes(r.status) && <button className={btn} disabled={busy === r.id} onClick={() => act(r.id, { action: 'reopen' }, 'Reserva reabierta')}>Reabrir</button>}
                  {r.customer_phone && <a className={`${btn} flex items-center gap-1`} href={waLink(r.customer_phone)} target="_blank" rel="noreferrer"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>}
                </div>
              </div>
              {isOpen && <Details r={r} onSave={note => act(r.id, { action: 'note', note }, 'Nota guardada')} />}
            </div>
          )
        })}
      </div>
    </>
  )
}

function Details({ r, onSave }: { r: Reservation; onSave: (note: string) => Promise<boolean> }) {
  const [note, setNote] = useState(r.internal_notes ?? '')
  return (
    <div className="grid gap-4 border-t bg-muted/30 px-4 py-4 text-sm md:grid-cols-3">
      <div className="space-y-1">
        <p><span className="text-muted-foreground">Teléfono:</span> {r.customer_phone ? `+${r.customer_phone}` : '—'}</p>
        <p><span className="text-muted-foreground">Correo:</span> {r.customer_email ?? '—'}</p>
        <p><span className="text-muted-foreground">Reservó:</span> {new Date(r.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p>
        {r.seated_at && <p><span className="text-muted-foreground">Llegó:</span> {new Date(r.seated_at).toLocaleTimeString('es-MX', { timeStyle: 'short' })}</p>}
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">Nota del cliente</p>
        <p className="whitespace-pre-wrap">{r.notes || '—'}</p>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Nota interna (solo el equipo)</p>
        <textarea className={field} rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Ej. Cliente frecuente, prefiere vista a la bahía" />
        <button className={btn} onClick={() => onSave(note)}>Guardar nota</button>
      </div>
    </div>
  )
}

function NewReservation({ date, slots, zones, onDone, onClose }: { date: string; slots: string[]; zones: Zone[]; onDone: () => void; onClose: () => void }) {
  const [f, setF] = useState({ source: 'phone', date, time: slots[0] ?? '21:00', party: '2', zone: '', name: '', phone: '', email: '', occasion: '', notes: '', lang: 'es' })
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function save() {
    setSaving(true)
    const time = f.source === 'walk_in' && !f.time ? new Date().toTimeString().slice(0, 5) : f.time
    const res = await fetch('/api/venue/reservations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, time, party: Number(f.party) }) })
    const data = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) { toast.error(data.error ?? 'No se pudo guardar'); return }
    toast.success(data.status === 'waitlist' ? `${data.code} quedó en lista de espera: no hay mesa que le quede` : `${data.code} · mesa ${data.table ?? 'por asignar'}`)
    onDone()
  }

  return (
    <section className="space-y-4 rounded-xl border p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Nueva reserva</h2>
        <button onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4 text-muted-foreground" /></button>
      </div>
      <div className="flex rounded-lg border p-0.5 text-xs w-fit">
        {([['phone', 'Por teléfono'], ['walk_in', 'Walk-in (llegó ahora)'], ['manual', 'Otra']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setF({ ...f, source: k, ...(k === 'walk_in' ? { time: new Date().toTimeString().slice(0, 5) } : {}) })} className={`rounded-md px-3 py-1.5 ${f.source === k ? 'bg-muted font-semibold' : 'text-muted-foreground'}`}>{l}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div><label className={label}>Fecha (noche)</label><input type="date" className={field} value={f.date} onChange={set('date')} /></div>
        <div><label className={label}>Llegada</label><input type="time" className={field} value={f.time} onChange={set('time')} list="venue-slots" />
          <datalist id="venue-slots">{slots.map(s => <option key={s} value={s} />)}</datalist></div>
        <div><label className={label}>Personas</label><input inputMode="numeric" className={field} value={f.party} onChange={e => setF({ ...f, party: e.target.value.replace(/\D/g, '') })} /></div>
        <div><label className={label}>Zona</label>
          <select className={field} value={f.zone} onChange={set('zone')}>
            <option value="">La mejor disponible</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2"><label className={label}>Nombre</label><input className={field} value={f.name} onChange={set('name')} /></div>
        <div><label className={label}>Teléfono {f.source === 'walk_in' && '(opcional)'}</label><input inputMode="tel" className={field} value={f.phone} onChange={set('phone')} placeholder="10 dígitos" /></div>
        <div><label className={label}>Correo (opcional)</label><input className={field} value={f.email} onChange={set('email')} /></div>
        <div><label className={label}>Ocasión</label>
          <select className={field} value={f.occasion} onChange={set('occasion')}>
            <option value="">—</option>
            {Object.entries(OCCASION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div><label className={label}>Idioma del cliente</label>
          <select className={field} value={f.lang} onChange={set('lang')}><option value="es">Español</option><option value="en">English</option></select>
        </div>
        <div className="sm:col-span-2"><label className={label}>Notas</label><input className={field} value={f.notes} onChange={set('notes')} /></div>
      </div>
      <button onClick={save} disabled={saving} className="rounded-lg bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Guardando…' : f.source === 'walk_in' ? 'Sentar ahora' : 'Guardar reserva'}</button>
    </section>
  )
}

'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Plus, X } from 'lucide-react'
import { fromZonedTime, toZonedTime } from 'date-fns-tz'
import { format } from 'date-fns'
import { createClient } from '@/lib/supabase/client'

interface Artist { name: string; role?: string; time?: string }
interface Night {
  id: string; slug: string; title: string; title_en: string | null; subtitle: string | null; genre: string | null
  description: string | null; description_en: string | null; event_date: string; ends_at: string | null
  price: number; is_open: boolean; image_url: string | null; lineup: unknown
}

const field = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500/40'
const label = 'mb-1 block text-xs font-medium text-muted-foreground'
const btn = 'rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-40'

// Reduce las fotos (hasta 1800 px, JPEG) antes de subirlas, igual que el editor de eventos
async function shrink(file: File): Promise<Blob> {
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    return await new Promise<Blob>(res => c.toBlob(b => res(b ?? file), 'image/jpeg', 0.85))
  } catch { return file }
}

export function CarteleraClient({ events, orgId, tz }: { events: Night[]; orgId: string; tz: string }) {
  const router = useRouter()
  const [edit, setEdit] = useState<Night | 'new' | null>(null)
  const [showPast, setShowPast] = useState(false)
  // Fuera del render se calcula una sola vez al montar
  const [now] = useState(() => Date.now())
  const upcoming = events.filter(e => new Date(e.ends_at ?? e.event_date).getTime() >= now)
  const past = events.filter(e => new Date(e.ends_at ?? e.event_date).getTime() < now).reverse()
  const toLocal = (iso: string) => format(toZonedTime(new Date(iso), tz), "yyyy-MM-dd'T'HH:mm")
  const fmt = (iso: string) => new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso))

  const Row = ({ e }: { e: Night }) => {
    const lineup = (Array.isArray(e.lineup) ? e.lineup : []) as Artist[]
    return (
      <button onClick={() => setEdit(e)} className="grid w-full grid-cols-[64px_1fr_auto] items-center gap-4 border-b px-4 py-3 text-left last:border-b-0 hover:bg-muted/40">
        {e.image_url ? <img src={e.image_url} alt="" className="h-16 w-16 rounded-lg object-cover" /> : <div className="grid h-16 w-16 place-items-center rounded-lg bg-gradient-to-br from-violet-500/30 to-sky-500/20 text-xl">🌙</div>}
        <div className="min-w-0">
          <p className="truncate font-semibold">{e.title}{e.genre ? <span className="font-normal text-muted-foreground"> · {e.genre}</span> : null}</p>
          <p className="text-sm text-muted-foreground first-letter:uppercase">{fmt(e.event_date)}</p>
          {lineup.length > 0 && <p className="truncate text-xs text-muted-foreground">{lineup.map(l => l.name).join(' · ')}</p>}
        </div>
        <div className="text-right text-xs">
          <p className={e.is_open ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}>{e.is_open ? 'Reservas abiertas' : 'Cerrada'}</p>
          <p className="text-muted-foreground">{e.price ? `Cover $${e.price.toLocaleString('es-MX')}` : 'Entrada libre'}</p>
        </div>
      </button>
    )
  }

  return (
    <div className="space-y-6">
      {edit
        ? <Editor key={edit === 'new' ? 'new' : edit.id} ev={edit === 'new' ? null : edit} orgId={orgId} tz={tz} toLocal={toLocal} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); router.refresh() }} />
        : <button onClick={() => setEdit('new')} className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white"><Plus className="h-4 w-4" />Nueva noche</button>}

      <section className="overflow-hidden rounded-xl border">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Próximas noches</h2>
        {upcoming.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No hay noches especiales programadas.</p>}
        {upcoming.map(e => <Row key={e.id} e={e} />)}
      </section>

      {past.length > 0 && (
        <section className="overflow-hidden rounded-xl border">
          <button onClick={() => setShowPast(s => !s)} className="w-full px-4 py-3 text-left text-sm font-semibold">{showPast ? '▾' : '▸'} Noches pasadas ({past.length})</button>
          {showPast && past.map(e => <Row key={e.id} e={e} />)}
        </section>
      )}
    </div>
  )
}

function Editor({ ev, orgId, tz, toLocal, onClose, onSaved }: { ev: Night | null; orgId: string; tz: string; toLocal: (iso: string) => string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    title: ev?.title ?? '', title_en: ev?.title_en ?? '', subtitle: ev?.subtitle ?? '', genre: ev?.genre ?? '',
    description: ev?.description ?? '', description_en: ev?.description_en ?? '',
    start: ev ? toLocal(ev.event_date) : '', end: ev?.ends_at ? toLocal(ev.ends_at) : '',
    price: String(ev?.price ?? 0), is_open: ev?.is_open ?? true,
  })
  const [lineup, setLineup] = useState<Artist[]>(((Array.isArray(ev?.lineup) ? ev!.lineup : []) as Artist[]).map(a => ({ name: a.name ?? '', role: a.role ?? '', time: a.time ?? '' })))
  const [image, setImage] = useState<string | null>(ev?.image_url ?? null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const updA = (i: number, p: Partial<Artist>) => setLineup(a => a.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const moveA = (i: number, d: number) => setLineup(a => { const b = [...a], j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j], b[i]]; return b })

  async function upload(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Eso no es una imagen'); return }
    setBusy(true)
    const supabase = createClient()
    const blob = await shrink(file)
    const path = `events/${orgId}/${crypto.randomUUID()}.jpg`
    const { error } = await supabase.storage.from('org-assets').upload(path, blob, { contentType: blob.type || 'image/jpeg' })
    setBusy(false)
    if (error) { toast.error(`No se pudo subir: ${error.message}`); return }
    setImage(supabase.storage.from('org-assets').getPublicUrl(path).data.publicUrl)
    toast.success('Imagen lista. Recuerda guardar')
  }

  async function post(body: Record<string, unknown>) {
    setBusy(true)
    const res = await fetch('/api/venue/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { toast.error(data.error ?? 'No se pudo guardar'); return false }
    return true
  }

  async function save() {
    if (!f.start) { toast.error('Elige la fecha y hora de inicio'); return }
    const ok = await post({
      id: ev?.id, ...f, price: Number(f.price) || 0,
      event_date: fromZonedTime(f.start, tz).toISOString(), ends_at: f.end ? fromZonedTime(f.end, tz).toISOString() : null,
      lineup: lineup.filter(a => a.name.trim()), image_url: image,
    })
    if (ok) { toast.success(ev ? 'Noche guardada' : 'Noche creada'); onSaved() }
  }

  return (
    <section className="space-y-5 rounded-xl border p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{ev ? ev.title : 'Nueva noche'}</h2>
        <button onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4 text-muted-foreground" /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Nombre</label><input className={field} value={f.title} onChange={set('title')} placeholder="Full Moon" /></div>
        <div><label className={label}>Nombre en inglés</label><input className={field} value={f.title_en} onChange={set('title_en')} /></div>
        <div><label className={label}>Frase</label><input className={field} value={f.subtitle} onChange={set('subtitle')} placeholder="Luna llena sobre La Audiencia" /></div>
        <div><label className={label}>Género</label><input className={field} value={f.genre} onChange={set('genre')} placeholder="Melodic house · Organic" /></div>
        <div><label className={label}>Descripción</label><textarea className={field} rows={3} value={f.description} onChange={set('description')} /></div>
        <div><label className={label}>Descripción en inglés</label><textarea className={field} rows={3} value={f.description_en} onChange={set('description_en')} /></div>
        <div><label className={label}>Inicio</label><input type="datetime-local" className={field} value={f.start} onChange={set('start')} /></div>
        <div><label className={label}>Cierre (opcional)</label><input type="datetime-local" className={field} value={f.end} onChange={set('end')} /></div>
        <div><label className={label}>Cover (MXN, 0 = entrada libre)</label><input inputMode="decimal" className={field} value={f.price} onChange={e => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, '') })} /></div>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.is_open} onChange={e => setF({ ...f, is_open: e.target.checked })} />Reservas abiertas para esta noche</label>
      </div>

      <div className="flex items-center gap-4">
        {image ? <img src={image} alt="Cartel" className="h-28 w-28 rounded-lg border object-cover" /> : <div className="grid h-28 w-28 place-items-center rounded-lg border text-xs text-muted-foreground">Sin imagen</div>}
        <div className="flex flex-col gap-2">
          <label className="cursor-pointer rounded-lg border px-4 py-2 text-sm">{busy ? 'Subiendo…' : image ? 'Cambiar imagen' : 'Subir imagen'}
            <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {image && <button className={`${btn} text-red-500`} onClick={() => setImage(null)}>Quitar imagen</button>}
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Line-up</h3>
          <p className="text-xs text-muted-foreground">El primero es el headliner: aparece destacado en el calendario de tu sitio.</p>
        </div>
        {lineup.map((a, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_100px_auto]">
            <input className={field} value={a.name} onChange={e => updA(i, { name: e.target.value })} placeholder="Nombre del DJ" />
            <input className={field} value={a.role ?? ''} onChange={e => updA(i, { role: e.target.value })} placeholder="Resident, Guest…" />
            <input type="time" className={field} value={a.time ?? ''} onChange={e => updA(i, { time: e.target.value })} />
            <div className="flex gap-1">
              <button className={btn} onClick={() => moveA(i, -1)} aria-label="Subir">↑</button>
              <button className={btn} onClick={() => moveA(i, 1)} aria-label="Bajar">↓</button>
              <button className={`${btn} text-red-500`} onClick={() => setLineup(l => l.filter((_, k) => k !== i))}>Quitar</button>
            </div>
          </div>
        ))}
        <button className="rounded-lg border border-dashed px-4 py-2 text-sm" onClick={() => setLineup(l => [...l, { name: '', role: '', time: '' }])}>+ Agregar artista</button>
      </div>

      <div className="flex gap-2">
        <button onClick={save} disabled={busy} className="rounded-lg bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : ev ? 'Guardar cambios' : 'Crear noche'}</button>
        {ev && <button className={`${btn} text-red-500`} disabled={busy} onClick={async () => {
          if (!confirm(`¿Borrar “${ev.title}”? Las reservas de esa noche se conservan.`)) return
          if (await post({ op: 'delete', id: ev.id })) { toast.success('Noche borrada'); onSaved() }
        }}>Borrar noche</button>}
      </div>
    </section>
  )
}

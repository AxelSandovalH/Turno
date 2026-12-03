'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Plus, Pencil, Trash2, X } from 'lucide-react'

interface Zone { id: string; slug: string; name: string; name_en: string | null; description: string | null; description_en: string | null; sort_order: number; is_active: boolean; is_bookable: boolean }
interface Table { id: string; zone_id: string; name: string; min_guests: number; max_guests: number; min_spend: number; shape: string; pos_x: number; pos_y: number; sort_order: number; is_active: boolean }
interface Res { id: string; code: string; table_id: string | null; status: string; arrival_time: string; party_size: number; customer_name: string; occasion: string | null }

const field = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500/40'
const label = 'mb-1 block text-xs font-medium text-muted-foreground'
const btn = 'rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-40'
const SHAPES: Record<string, string> = { round: 'Redonda', square: 'Cuadrada', lounge: 'Lounge', bar: 'Barra' }
const money = (n: number) => `$${n.toLocaleString('es-MX')}`
const OCCASION: Record<string, string> = { birthday: 'Cumpleaños', anniversary: 'Aniversario', business: 'Negocios', celebration: 'Celebración' }

/** Lleva a la vista el formulario recién abierto (aparece debajo del plano). */
function useReveal() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [])
  return ref
}

async function floor(body: Record<string, unknown>) {
  const res = await fetch('/api/venue/floor', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) { toast.error(data.error ?? 'No se pudo guardar'); return null }
  return data
}

export function MesasClient({ date, today, zones, tables, reservations }: { date: string; today: string; zones: Zone[]; tables: Table[]; reservations: Res[] }) {
  const router = useRouter()
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? '')
  const [editZone, setEditZone] = useState<Partial<Zone> | null>(null)
  const [editTable, setEditTable] = useState<Partial<Table> | null>(null)
  const zone = zones.find(z => z.id === zoneId) ?? zones[0]
  const zoneTables = tables.filter(t => t.zone_id === zone?.id)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {zones.map(z => (
          <button key={z.id} onClick={() => setZoneId(z.id)}
            className={`rounded-full border px-4 py-1.5 text-sm ${zone?.id === z.id ? 'border-violet-500 bg-violet-500/10 font-semibold' : ''} ${!z.is_active ? 'opacity-50' : ''}`}>
            {z.name} <span className="text-xs text-muted-foreground">{tables.filter(t => t.zone_id === z.id && t.is_active).length}</span>
          </button>
        ))}
        <button onClick={() => setEditZone({ is_active: true, is_bookable: true, sort_order: zones.length + 1 })} className="flex items-center gap-1 rounded-full border border-dashed px-4 py-1.5 text-sm text-muted-foreground"><Plus className="h-3.5 w-3.5" />Zona</button>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Estado de la noche</span>
          <input type="date" className="rounded-lg border bg-background px-3 py-1.5 text-sm" value={date} onChange={e => e.target.value && router.push(`/mesas?fecha=${e.target.value}`)} />
          {date !== today && <button className={btn} onClick={() => router.push('/mesas')}>Hoy</button>}
        </div>
      </div>

      {editZone && <ZoneForm z={editZone} onClose={() => setEditZone(null)} onSaved={id => { setEditZone(null); if (id) setZoneId(id); router.refresh() }} />}

      {!zone && !editZone && <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">Crea tu primera zona (por ejemplo Terraza, Lounge o Barra) para empezar a acomodar mesas.</p>}

      {zone && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{zone.name}{!zone.is_bookable && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">No se reserva en línea</span>}{!zone.is_active && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">Inactiva</span>}</h2>
              {zone.description && <p className="max-w-2xl text-sm text-muted-foreground">{zone.description}</p>}
            </div>
            <div className="flex gap-2">
              <button className={`${btn} flex items-center gap-1`} onClick={() => setEditZone(zone)}><Pencil className="h-3.5 w-3.5" />Editar zona</button>
              <button className={`${btn} flex items-center gap-1 text-red-500`} onClick={async () => {
                if (!confirm(`¿Borrar la zona “${zone.name}” y sus mesas?`)) return
                if (await floor({ op: 'zone.delete', id: zone.id })) { toast.success('Zona borrada'); setZoneId(''); router.refresh() }
              }}><Trash2 className="h-3.5 w-3.5" />Borrar</button>
            </div>
          </div>

          <FloorPlan key={zone.id + zoneTables.map(t => `${t.id}${t.pos_x}${t.pos_y}`).join()} tables={zoneTables.filter(t => t.is_active)} reservations={reservations} onEdit={t => setEditTable(t)} onMoved={() => router.refresh()} />

          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-emerald-500/60 bg-emerald-500/10" />Libre</span>
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-sky-500 bg-sky-500/30" />Reservada</span>
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-violet-500 bg-violet-500/50" />Sentada</span>
          </div>

          {editTable && <TableForm t={editTable} zones={zones} reservation={reservations.find(r => r.table_id === editTable.id)} onClose={() => setEditTable(null)} onSaved={() => { setEditTable(null); router.refresh() }} />}

          <div className="overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h3 className="text-sm font-semibold">Mesas de {zone.name}</h3>
              <button className={`${btn} flex items-center gap-1`} onClick={() => setEditTable({ zone_id: zone.id, min_guests: 2, max_guests: 4, min_spend: 0, shape: 'round', is_active: true, pos_x: 50, pos_y: 50, sort_order: zoneTables.length + 1 })}><Plus className="h-3.5 w-3.5" />Mesa</button>
            </div>
            {zoneTables.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Esta zona aún no tiene mesas.</p>}
            {zoneTables.map(t => (
              <div key={t.id} className={`grid grid-cols-[80px_1fr_auto] items-center gap-3 border-b px-4 py-2.5 text-sm last:border-b-0 ${!t.is_active ? 'opacity-50' : ''}`}>
                <span className="font-semibold">{t.name}</span>
                <span className="text-muted-foreground">{t.min_guests}–{t.max_guests} pax · {SHAPES[t.shape] ?? t.shape}{t.min_spend ? ` · consumo mínimo ${money(t.min_spend)}` : ''}{!t.is_active ? ' · inactiva' : ''}</span>
                <button className={btn} onClick={() => setEditTable(t)}>Editar</button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** Plano de la zona: arrastra para mover (se guarda al soltar); click abre la mesa con su reserva de la noche. */
function FloorPlan({ tables, reservations, onEdit, onMoved }: { tables: Table[]; reservations: Res[]; onEdit: (t: Table) => void; onMoved: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>(() => Object.fromEntries(tables.map(t => [t.id, { x: t.pos_x, y: t.pos_y }])))
  const drag = useRef<{ id: string; moved: boolean; x: number; y: number; sx: number; sy: number } | null>(null)

  useEffect(() => {
    function move(e: PointerEvent) {
      const d = drag.current, box = ref.current?.getBoundingClientRect()
      if (!d || !box) return
      const x = Math.min(Math.max(((e.clientX - box.left) / box.width) * 100, 3), 97)
      const y = Math.min(Math.max(((e.clientY - box.top) / box.height) * 100, 4), 96)
      // Un temblor del dedo no cuenta como arrastre: así el click sigue abriendo la mesa
      if (!d.moved && Math.abs(x - d.sx) + Math.abs(y - d.sy) < 1.2) return
      d.moved = true; d.x = x; d.y = y
      setPos(p => ({ ...p, [d.id]: { x, y } }))
    }
    async function up() {
      const d = drag.current
      drag.current = null
      if (!d) return
      if (!d.moved) { const t = tables.find(x => x.id === d.id); if (t) onEdit(t); return }
      const ok = await floor({ op: 'table.move', moves: [{ id: d.id, pos_x: d.x, pos_y: d.y }] })
      if (ok) { toast.success('Posición guardada'); onMoved() }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [tables, onEdit, onMoved])

  return (
    <div ref={ref} className="relative aspect-[16/9] w-full touch-none select-none overflow-hidden rounded-2xl border bg-[radial-gradient(circle,rgba(127,127,127,.18)_1px,transparent_1px)] [background-size:22px_22px]">
      {tables.length === 0 && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Agrega mesas para verlas en el plano</p>}
      {tables.map(t => {
        const r = reservations.find(x => x.table_id === t.id)
        const p = pos[t.id] ?? { x: t.pos_x, y: t.pos_y }
        const size = Math.min(4 + t.max_guests * 0.9, 13)
        const state = !r ? 'free' : r.status === 'seated' || r.status === 'completed' ? 'seated' : 'reserved'
        const cls = state === 'free' ? 'border-emerald-500/60 bg-emerald-500/10' : state === 'seated' ? 'border-violet-500 bg-violet-500/50 text-white' : 'border-sky-500 bg-sky-500/30'
        const shape = t.shape === 'round' ? 'rounded-full' : t.shape === 'bar' ? 'rounded-md' : t.shape === 'lounge' ? 'rounded-2xl' : 'rounded-lg'
        return (
          <div
            key={t.id}
            onPointerDown={e => { e.preventDefault(); drag.current = { id: t.id, moved: false, x: p.x, y: p.y, sx: p.x, sy: p.y } }}
            className={`absolute flex -translate-x-1/2 -translate-y-1/2 cursor-grab flex-col items-center justify-center border-2 text-center shadow-sm active:cursor-grabbing ${shape} ${cls}`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${t.shape === 'lounge' || t.shape === 'bar' ? size * 1.5 : size}%`, aspectRatio: t.shape === 'lounge' || t.shape === 'bar' ? '1.5' : '1' }}
            title={r ? `${r.customer_name} · ${r.party_size} pax · ${r.arrival_time}` : `${t.name} libre`}
          >
            <span className="text-xs font-bold leading-none">{t.name}</span>
            <span className="mt-0.5 text-[10px] leading-none opacity-80">{r ? `${r.arrival_time} · ${r.party_size}p` : `${t.min_guests}-${t.max_guests}`}</span>
          </div>
        )
      })}
    </div>
  )
}

function ZoneForm({ z, onClose, onSaved }: { z: Partial<Zone>; onClose: () => void; onSaved: (id?: string) => void }) {
  const reveal = useReveal()
  const [f, setF] = useState({ name: z.name ?? '', name_en: z.name_en ?? '', description: z.description ?? '', description_en: z.description_en ?? '', sort_order: String(z.sort_order ?? 0), is_active: z.is_active !== false, is_bookable: z.is_bookable !== false })
  const [saving, setSaving] = useState(false)
  return (
    <section ref={reveal} className="space-y-3 rounded-xl border p-5">
      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{z.id ? 'Editar zona' : 'Nueva zona'}</h3><button onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4 text-muted-foreground" /></button></div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_100px]">
        <div><label className={label}>Nombre</label><input className={field} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Terrace" /></div>
        <div><label className={label}>Nombre en inglés</label><input className={field} value={f.name_en} onChange={e => setF({ ...f, name_en: e.target.value })} /></div>
        <div><label className={label}>Orden</label><input inputMode="numeric" className={field} value={f.sort_order} onChange={e => setF({ ...f, sort_order: e.target.value.replace(/\D/g, '') })} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Descripción (aparece en tu sitio)</label><textarea className={field} rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
        <div><label className={label}>Descripción en inglés</label><textarea className={field} rows={2} value={f.description_en} onChange={e => setF({ ...f, description_en: e.target.value })} /></div>
      </div>
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_bookable} onChange={e => setF({ ...f, is_bookable: e.target.checked })} />Se reserva en línea</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} />Activa</label>
      </div>
      <button disabled={saving} className="rounded-lg bg-violet-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50" onClick={async () => {
        setSaving(true); const d = await floor({ op: 'zone.save', id: z.id, ...f }); setSaving(false)
        if (d) { toast.success('Zona guardada'); onSaved(d.id) }
      }}>{saving ? 'Guardando…' : 'Guardar zona'}</button>
    </section>
  )
}

function TableForm({ t, zones, reservation, onClose, onSaved }: { t: Partial<Table>; zones: Zone[]; reservation?: Res; onClose: () => void; onSaved: () => void }) {
  const reveal = useReveal()
  const [f, setF] = useState({ name: t.name ?? '', zone_id: t.zone_id ?? zones[0]?.id ?? '', min_guests: String(t.min_guests ?? 1), max_guests: String(t.max_guests ?? 4), min_spend: String(t.min_spend ?? 0), shape: t.shape ?? 'round', is_active: t.is_active !== false, sort_order: String(t.sort_order ?? 0) })
  const [saving, setSaving] = useState(false)
  const num = (k: 'min_guests' | 'max_guests' | 'min_spend' | 'sort_order') => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value.replace(/[^\d.]/g, '') })
  return (
    <section ref={reveal} className="space-y-3 rounded-xl border p-5">
      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{t.id ? `Mesa ${t.name}` : 'Nueva mesa'}</h3><button onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4 text-muted-foreground" /></button></div>
      {reservation && (
        <div className="rounded-lg bg-sky-500/10 p-3 text-sm">
          <p className="font-medium">{reservation.customer_name} · {reservation.party_size} pax · {reservation.arrival_time}</p>
          <p className="text-xs text-muted-foreground">{reservation.code} · {reservation.status === 'seated' ? 'Sentada' : reservation.status === 'completed' ? 'Completada' : 'Reservada'}{reservation.occasion ? ` · ${OCCASION[reservation.occasion] ?? reservation.occasion}` : ''}</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <div><label className={label}>Nombre</label><input className={field} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="T1" /></div>
        <div><label className={label}>Zona</label><select className={field} value={f.zone_id} onChange={e => setF({ ...f, zone_id: e.target.value })}>{zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></div>
        <div><label className={label}>Mín. personas</label><input inputMode="numeric" className={field} value={f.min_guests} onChange={num('min_guests')} /></div>
        <div><label className={label}>Máx. personas</label><input inputMode="numeric" className={field} value={f.max_guests} onChange={num('max_guests')} /></div>
        <div><label className={label}>Consumo mínimo (MXN)</label><input inputMode="decimal" className={field} value={f.min_spend} onChange={num('min_spend')} /></div>
        <div><label className={label}>Forma</label><select className={field} value={f.shape} onChange={e => setF({ ...f, shape: e.target.value })}>{Object.entries(SHAPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className={label}>Orden</label><input inputMode="numeric" className={field} value={f.sort_order} onChange={num('sort_order')} /></div>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} />Activa</label>
      </div>
      <div className="flex gap-2">
        <button disabled={saving} className="rounded-lg bg-violet-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50" onClick={async () => {
          setSaving(true); const d = await floor({ op: 'table.save', id: t.id, ...f, ...(t.id ? {} : { pos_x: t.pos_x, pos_y: t.pos_y }) }); setSaving(false)
          if (d) { toast.success('Mesa guardada'); onSaved() }
        }}>{saving ? 'Guardando…' : 'Guardar mesa'}</button>
        {t.id && <button className={`${btn} text-red-500`} onClick={async () => {
          if (!confirm(`¿Borrar la mesa ${t.name}?`)) return
          if (await floor({ op: 'table.delete', id: t.id })) { toast.success('Mesa borrada'); onSaved() }
        }}>Borrar mesa</button>}
      </div>
    </section>
  )
}

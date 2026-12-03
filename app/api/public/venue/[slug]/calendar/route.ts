import { addDays, format } from 'date-fns'
import { createServiceClient } from '@/lib/supabase/service'
import { ACTIVE_STATUSES, bookingWindow, isDate, loadFloor, loadNightEvents, loadVenue, nightSchedule } from '@/lib/venue/availability'
import { json, preflight } from '@/lib/venue/cors'

export const OPTIONS = preflight

/**
 * Las noches que vienen: si abre, qué hay en la cartelera y qué tan llena va (open | limited | full).
 * Sirve para pintar el calendario del sitio sin pedir disponibilidad día por día.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const url = new URL(req.url)
  const db = createServiceClient()
  const venue = await loadVenue(db, slug)
  if (!venue) return json(req, { error: 'Not found' }, { status: 404 })
  const { org, settings, tz } = venue

  const win = bookingWindow(settings, tz)
  const fromQ = url.searchParams.get('from') ?? ''
  const from = isDate(fromQ) && fromQ > win.first ? fromQ : win.first
  const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 42, 1), 120)
  const toRaw = format(addDays(new Date(`${from}T12:00:00Z`), days - 1), 'yyyy-MM-dd')
  const to = toRaw > win.last ? win.last : toRaw

  const [{ zones, tables }, events, { data: res }] = await Promise.all([
    loadFloor(db, org.id),
    loadNightEvents(db, org.id, tz, from, to),
    db.from('reservations').select('service_date, table_id').eq('organization_id', org.id).gte('service_date', from).lte('service_date', to).in('status', ACTIVE_STATUSES).not('table_id', 'is', null),
  ])
  const bookable = tables.filter(t => zones.some(z => z.id === t.zone_id && z.is_bookable)).length
  const takenByDate = new Map<string, number>()
  for (const r of res ?? []) takenByDate.set(r.service_date, (takenByDate.get(r.service_date) ?? 0) + 1)

  const nights = []
  for (let d = from; d <= to; d = format(addDays(new Date(`${d}T12:00:00Z`), 1), 'yyyy-MM-dd')) {
    const ev = events.get(d)
    const sch = nightSchedule(settings, d, ev, tz)
    if (!sch) { nights.push({ date: d, open: false }); continue }
    const free = bookable - (takenByDate.get(d) ?? 0)
    const level = bookable === 0 || free <= 0 ? 'full' : free / bookable <= 0.25 ? 'limited' : 'open'
    nights.push({
      date: d, open: true, opens: sch.open, closes: sch.close, level,
      event: ev ? { slug: ev.slug, title: ev.title, title_en: ev.title_en, genre: ev.genre, image_url: ev.image_url, headliner: Array.isArray(ev.lineup) ? (ev.lineup[0] as { name?: string })?.name ?? null : null } : null,
    })
  }
  return json(req, { from, to, nights }, { origins: settings.allowed_origins, cache: 'public, s-maxage=30, stale-while-revalidate=120' })
}

import { addDays, format } from 'date-fns'
import { toZonedTime } from 'date-fns-tz'
import type { createServiceClient } from '@/lib/supabase/service'
import { parseVenueSettings, nightMinutes, minutesToHHMM, type VenueSettings, type VenueNight } from './settings'

type DB = ReturnType<typeof createServiceClient>

export interface VenueOrg { id: string; name: string; slug: string; timezone: string | null; venue_settings: unknown; business_type: string | null }

export interface ZoneRow { id: string; slug: string; name: string; name_en: string | null; description: string | null; description_en: string | null; image_url: string | null; sort_order: number; is_bookable: boolean }
export interface TableRow { id: string; zone_id: string; name: string; min_guests: number; max_guests: number; min_spend: number; shape: string; pos_x: number; pos_y: number; sort_order: number }
export interface NightEvent { id: string; slug: string; title: string; title_en: string | null; subtitle: string | null; description: string | null; description_en: string | null; genre: string | null; event_date: string; ends_at: string | null; image_url: string | null; lineup: unknown; price: number; currency: string; is_open: boolean }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const ACTIVE = ['pending', 'confirmed', 'seated', 'completed']

export const isDate = (s: string) => DATE.test(s) && !isNaN(new Date(`${s}T12:00:00Z`).getTime())

/** Fecha y minutos "de noche" actuales en la zona del negocio (la 1 am todavía es la noche anterior). */
export function venueNow(tz: string) {
  const now = toZonedTime(new Date(), tz)
  const mins = now.getHours() * 60 + now.getMinutes()
  if (now.getHours() < 6) return { date: format(addDays(now, -1), 'yyyy-MM-dd'), minutes: mins + 24 * 60 }
  return { date: format(now, 'yyyy-MM-dd'), minutes: mins }
}

export async function loadVenue(db: DB, slug: string) {
  const { data: org } = await db.from('organizations')
    .select('id, name, slug, timezone, venue_settings, business_type, logo_url, primary_color, address, phone, email, whatsapp_number, currency, ultramsg_instance, ultramsg_token')
    .eq('slug', slug).eq('is_active', true).eq('business_type', 'venue').maybeSingle()
  if (!org) return null
  return { org, settings: parseVenueSettings(org.venue_settings), tz: org.timezone || 'America/Mexico_City' }
}

export async function loadFloor(db: DB, orgId: string) {
  const [{ data: zones }, { data: tables }] = await Promise.all([
    db.from('venue_zones').select('id, slug, name, name_en, description, description_en, image_url, sort_order, is_bookable').eq('organization_id', orgId).eq('is_active', true).order('sort_order'),
    db.from('venue_tables').select('id, zone_id, name, min_guests, max_guests, min_spend, shape, pos_x, pos_y, sort_order').eq('organization_id', orgId).eq('is_active', true).order('sort_order'),
  ])
  return { zones: (zones ?? []) as ZoneRow[], tables: ((tables ?? []) as TableRow[]).map(t => ({ ...t, min_spend: Number(t.min_spend), pos_x: Number(t.pos_x), pos_y: Number(t.pos_y) })) }
}

/** Noches de la cartelera (eventos kind='night') entre dos fechas, indexadas por la fecha local de la noche. */
export async function loadNightEvents(db: DB, orgId: string, tz: string, from: string, to: string) {
  const { data } = await db.from('events')
    .select('id, slug, title, title_en, subtitle, description, description_en, genre, event_date, ends_at, image_url, lineup, price, currency, is_open')
    .eq('organization_id', orgId).eq('kind', 'night')
    // Holgura de medio día a cada lado: la fecha se decide abajo en la zona del negocio
    .gte('event_date', `${format(addDays(new Date(`${from}T12:00:00Z`), -1), 'yyyy-MM-dd')}T12:00:00Z`)
    .lt('event_date', `${format(addDays(new Date(`${to}T12:00:00Z`), 1), 'yyyy-MM-dd')}T12:00:00Z`).order('event_date')
  const byDate = new Map<string, NightEvent>()
  for (const ev of (data ?? []) as NightEvent[]) {
    const local = toZonedTime(new Date(ev.event_date), tz)
    const d = local.getHours() < 6 ? format(addDays(local, -1), 'yyyy-MM-dd') : format(local, 'yyyy-MM-dd')
    if (d >= from && d <= to && !byDate.has(d)) byDate.set(d, ev)
  }
  return byDate
}

/** Horario de una noche: el de la semana, o el de la noche especial de la cartelera si ese día normalmente no abre. */
export function nightSchedule(settings: VenueSettings, date: string, event?: NightEvent, tz = 'America/Mexico_City'): VenueNight | null {
  const weekday = String(new Date(`${date}T12:00:00Z`).getUTCDay())
  const base = settings.nights[weekday]
  if (base) return base
  if (!event) return null
  const start = toZonedTime(new Date(event.event_date), tz)
  const open = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
  return { open, close: '02:00' }
}

export function arrivalSlots(settings: VenueSettings, night: VenueNight, isToday: boolean, nowMinutes: number): string[] {
  const start = nightMinutes(night.open)
  const end = night.last_seating ? nightMinutes(night.last_seating) : nightMinutes(night.close) - 120
  const out: string[] = []
  for (let m = start; m <= end; m += settings.slot_minutes) {
    if (isToday && m < nowMinutes + 30) continue
    out.push(minutesToHHMM(m))
  }
  return out
}

/** Mesas ocupadas esa noche (reservas activas con mesa asignada). */
export async function takenTables(db: DB, orgId: string, date: string) {
  const { data } = await db.from('reservations').select('table_id').eq('organization_id', orgId).eq('service_date', date).in('status', ACTIVE).not('table_id', 'is', null)
  return new Set((data ?? []).map(r => r.table_id as string))
}

/** Mejor mesa libre para el grupo: la más chica que cabe y, a igualdad, la de menor consumo mínimo. */
export function bestTable(tables: TableRow[], taken: Set<string>, party: number, zoneId?: string | null) {
  return tables
    .filter(t => !taken.has(t.id) && t.min_guests <= party && t.max_guests >= party && (!zoneId || t.zone_id === zoneId))
    .sort((a, b) => a.max_guests - b.max_guests || a.min_spend - b.min_spend || a.sort_order - b.sort_order)
}

export function bookingWindow(settings: VenueSettings, tz: string) {
  const now = venueNow(tz)
  const last = format(addDays(new Date(`${now.date}T12:00:00Z`), settings.booking_days), 'yyyy-MM-dd')
  return { first: now.date, last, nowMinutes: now.minutes }
}

export { ACTIVE as ACTIVE_STATUSES, parseVenueSettings }

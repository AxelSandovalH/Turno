import { createServiceClient } from '@/lib/supabase/service'
import { parseVenueSettings, venueNow } from '@/lib/venue/availability'
import { json, preflight } from '@/lib/venue/cors'
import { publicEvent } from '@/lib/venue/public'

export const OPTIONS = preflight

const TOKEN = /^[a-f0-9]{40,80}$/

async function load(token: string) {
  if (!TOKEN.test(token)) return null
  const db = createServiceClient()
  const { data: r } = await db.from('reservations')
    .select('id, organization_id, code, status, service_date, arrival_time, party_size, customer_name, occasion, notes, lang, deposit_amount, deposit_status, zone_id, table_id, event_id, created_at')
    .eq('public_token', token).maybeSingle()
  if (!r) return null
  const [{ data: org }, { data: zone }, { data: table }, { data: ev }] = await Promise.all([
    db.from('organizations').select('name, slug, timezone, venue_settings, address').eq('id', r.organization_id).single(),
    r.zone_id ? db.from('venue_zones').select('name, name_en, slug').eq('id', r.zone_id).maybeSingle() : Promise.resolve({ data: null }),
    r.table_id ? db.from('venue_tables').select('name').eq('id', r.table_id).maybeSingle() : Promise.resolve({ data: null }),
    r.event_id ? db.from('events').select('slug, title, title_en, subtitle, description, description_en, genre, event_date, ends_at, image_url, lineup, price, currency, is_open').eq('id', r.event_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  return { db, r, org: org!, zone, table, ev }
}

/** El pase digital de una reserva (lo que ve el cliente con su liga). Sin teléfono ni correo. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const found = await load(token)
  if (!found) return json(req, { error: 'Not found' }, { status: 404 })
  const { r, org, zone, table, ev } = found
  const settings = parseVenueSettings(org.venue_settings)
  const now = venueNow(org.timezone || 'America/Mexico_City')
  return json(req, {
    reservation: {
      code: r.code, status: r.status, date: r.service_date, time: r.arrival_time, party: r.party_size,
      name: r.customer_name, occasion: r.occasion, notes: r.notes, lang: r.lang,
      zone: zone ? { name: zone.name, name_en: zone.name_en, slug: zone.slug } : null,
      table: table?.name ?? null,
      can_cancel: ['pending', 'confirmed', 'waitlist'].includes(r.status) && r.service_date >= now.date && r.deposit_status !== 'paid',
      payment: r.deposit_status === 'none' ? null : { status: r.deposit_status, amount: Number(r.deposit_amount), currency: (ev?.currency ?? 'mxn').toLowerCase() },
    },
    venue: { name: org.name, slug: org.slug, address: org.address, hold_minutes: settings.hold_minutes, ...settings.public },
    event: ev ? publicEvent(ev) : null,
  }, { origins: settings.allowed_origins })
}

/** El cliente cancela desde su pase. Libera la mesa al instante. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const b = await req.json().catch(() => ({}))
  if (b?.action !== 'cancel') return json(req, { error: 'Invalid action' }, { status: 400 })
  const found = await load(token)
  if (!found) return json(req, { error: 'Not found' }, { status: 404 })
  const { db, r, org } = found
  const now = venueNow(org.timezone || 'America/Mexico_City')
  if (!['pending', 'confirmed', 'waitlist'].includes(r.status) || r.service_date < now.date)
    return json(req, { error: 'Esta reserva ya no se puede cancelar', error_en: 'This reservation can no longer be cancelled' }, { status: 409 })
  await db.from('reservations').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', r.id)
  return json(req, { ok: true, status: 'cancelled' })
}

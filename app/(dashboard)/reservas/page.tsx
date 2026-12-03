import { byNightTime } from '@/lib/venue/settings'
import { createServiceClient } from '@/lib/supabase/service'
import { requireVenue } from '@/lib/venue/admin'
import { arrivalSlots, bookingWindow, isDate, loadFloor, loadNightEvents, nightSchedule, venueNow } from '@/lib/venue/availability'
import { ReservasClient, type Reservation } from './reservas-client'

export const dynamic = 'force-dynamic'

export default async function ReservasPage({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  const { organization, settings, tz } = await requireVenue()
  const { fecha } = await searchParams
  const today = venueNow(tz).date
  const date = fecha && isDate(fecha) ? fecha : today

  const db = createServiceClient()
  const [{ data: rows }, floor, events] = await Promise.all([
    db.from('reservations')
      .select('id, code, status, service_date, arrival_time, party_size, customer_name, customer_phone, customer_email, occasion, notes, internal_notes, lang, source, zone_id, table_id, seated_at, created_at')
      .eq('organization_id', organization.id).eq('service_date', date).order('arrival_time').order('created_at'),
    loadFloor(db, organization.id),
    loadNightEvents(db, organization.id, tz, date, date),
  ])
  const event = events.get(date) ?? null
  const night = nightSchedule(settings, date, event ?? undefined, tz)
  const win = bookingWindow(settings, tz)
  const slots = night ? arrivalSlots(settings, night, false, win.nowMinutes) : []

  return (
    <div data-wide className="space-y-6">
      <ReservasClient
        date={date}
        today={today}
        reservations={(rows ?? []) as Reservation[]}
        zones={floor.zones.map(z => ({ id: z.id, name: z.name }))}
        tables={floor.tables.map(t => ({ id: t.id, name: t.name, zone_id: t.zone_id, min_guests: t.min_guests, max_guests: t.max_guests, min_spend: t.min_spend }))}
        night={night ? { open: night.open, close: night.close } : null}
        event={event ? { title: event.title, genre: event.genre, lineup: Array.isArray(event.lineup) ? byNightTime(event.lineup as { name: string; time?: string }[]) : [] } : null}
        slots={slots}
        holdMinutes={settings.hold_minutes}
      />
    </div>
  )
}

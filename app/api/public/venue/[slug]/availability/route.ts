import { createServiceClient } from '@/lib/supabase/service'
import { arrivalSlots, bestTable, bookingWindow, isDate, loadFloor, loadNightEvents, loadVenue, nightSchedule, takenTables } from '@/lib/venue/availability'
import { json, preflight } from '@/lib/venue/cors'
import { publicEvent } from '@/lib/venue/public'

export const OPTIONS = preflight

/** Disponibilidad de una noche para un grupo: horarios de llegada y zonas con mesa libre (sin revelar qué mesa). */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const url = new URL(req.url)
  const date = url.searchParams.get('date') ?? ''
  const party = Math.floor(Number(url.searchParams.get('party')) || 2)

  const db = createServiceClient()
  const venue = await loadVenue(db, slug)
  if (!venue) return json(req, { error: 'Not found' }, { status: 404 })
  const { org, settings, tz } = venue
  const origins = settings.allowed_origins

  if (!isDate(date)) return json(req, { error: 'Invalid date' }, { status: 400, origins })
  const win = bookingWindow(settings, tz)
  if (date < win.first || date > win.last) return json(req, { date, open: false, reason: 'out_of_window', slots: [], zones: [] }, { origins })
  if (party < 1 || party > settings.max_party) return json(req, { date, open: true, reason: 'party_size', max_party: settings.max_party, slots: [], zones: [] }, { origins })

  const events = await loadNightEvents(db, org.id, tz, date, date)
  const event = events.get(date)
  const night = nightSchedule(settings, date, event, tz)
  if (!night) return json(req, { date, open: false, reason: 'closed', slots: [], zones: [] }, { origins })

  const [{ zones, tables }, taken] = await Promise.all([loadFloor(db, org.id), takenTables(db, org.id, date)])
  const slots = arrivalSlots(settings, night, date === win.first, win.nowMinutes)
  const zoneAvail = zones.filter(z => z.is_bookable).map(z => {
    const fits = bestTable(tables, taken, party, z.id)
    return {
      id: z.id, slug: z.slug, name: z.name, name_en: z.name_en, description: z.description, description_en: z.description_en, image_url: z.image_url,
      available: fits.length > 0, tables_left: fits.length, min_spend: fits.length ? fits[0].min_spend : null,
    }
  })

  return json(req, {
    date, open: true, opens: night.open, closes: night.close, party,
    slots, zones: zoneAvail,
    // Sin mesa en ninguna zona la reserva entra a lista de espera
    waitlist: zoneAvail.every(z => !z.available),
    event: event ? publicEvent(event) : null,
  }, { origins })
}

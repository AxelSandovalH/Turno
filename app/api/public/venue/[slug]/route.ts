import { addDays, format } from 'date-fns'
import { createServiceClient } from '@/lib/supabase/service'
import { bookingWindow, loadFloor, loadNightEvents, loadVenue } from '@/lib/venue/availability'
import { json, preflight } from '@/lib/venue/cors'
import { publicEvent } from '@/lib/venue/public'

export const OPTIONS = preflight

/**
 * Perfil público del venue para su sitio: horarios, zonas, cartelera próxima y menú.
 * Nunca expone credenciales, costos ni datos de clientes.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const db = createServiceClient()
  const venue = await loadVenue(db, slug)
  if (!venue) return json(req, { error: 'Not found' }, { status: 404 })
  const { org, settings, tz } = venue

  const win = bookingWindow(settings, tz)
  const horizon = format(addDays(new Date(`${win.first}T12:00:00Z`), 120), 'yyyy-MM-dd')
  const [{ zones, tables }, events, menu] = await Promise.all([
    loadFloor(db, org.id),
    loadNightEvents(db, org.id, tz, win.first, horizon),
    loadMenu(db, org.id),
  ])

  return json(req, {
    venue: {
      name: org.name, slug: org.slug, timezone: tz, currency: (org.currency ?? 'mxn').toLowerCase(),
      logo_url: org.logo_url, color: org.primary_color, address: org.address,
      ...settings.public,
    },
    booking: {
      nights: settings.nights, slot_minutes: settings.slot_minutes, max_party: settings.max_party,
      first_date: win.first, last_date: win.last, occasions: settings.occasions, hold_minutes: settings.hold_minutes,
    },
    zones: zones.filter(z => z.is_bookable).map(z => {
      const zt = tables.filter(t => t.zone_id === z.id)
      return {
        id: z.id, slug: z.slug, name: z.name, name_en: z.name_en, description: z.description, description_en: z.description_en, image_url: z.image_url,
        min_guests: zt.length ? Math.min(...zt.map(t => t.min_guests)) : null,
        max_guests: zt.length ? Math.max(...zt.map(t => t.max_guests)) : null,
        min_spend_from: zt.length ? Math.min(...zt.map(t => t.min_spend)) : null,
      }
    }),
    events: [...events.entries()].map(([date, e]) => ({ date, ...publicEvent(e) })),
    menu,
  }, { origins: settings.allowed_origins, cache: 'public, s-maxage=60, stale-while-revalidate=300' })
}

async function loadMenu(db: ReturnType<typeof createServiceClient>, orgId: string) {
  const [{ data: cats }, { data: items }] = await Promise.all([
    db.from('menu_categories').select('id, name, sort_order').eq('organization_id', orgId).order('sort_order'),
    db.from('menu_items').select('category_id, name, description, price, image_url, sort_order').eq('organization_id', orgId).eq('is_available', true).order('sort_order'),
  ])
  return (cats ?? []).map(c => ({
    name: c.name,
    items: (items ?? []).filter(i => i.category_id === c.id).map(i => ({ name: i.name, description: i.description, price: Number(i.price), image_url: i.image_url })),
  })).filter(c => c.items.length)
}

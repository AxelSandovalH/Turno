import { createServiceClient } from '@/lib/supabase/service'
import { requireVenue } from '@/lib/venue/admin'
import { isDate, venueNow } from '@/lib/venue/availability'
import { MesasClient } from './mesas-client'

export const dynamic = 'force-dynamic'

export default async function MesasPage({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  const { organization, tz } = await requireVenue()
  const { fecha } = await searchParams
  const today = venueNow(tz).date
  const date = fecha && isDate(fecha) ? fecha : today

  const db = createServiceClient()
  const [{ data: zones }, { data: tables }, { data: res }] = await Promise.all([
    db.from('venue_zones').select('id, slug, name, name_en, description, description_en, sort_order, is_active, is_bookable').eq('organization_id', organization.id).order('sort_order'),
    db.from('venue_tables').select('id, zone_id, name, min_guests, max_guests, min_spend, shape, pos_x, pos_y, sort_order, is_active').eq('organization_id', organization.id).order('sort_order'),
    db.from('reservations').select('id, code, table_id, status, arrival_time, party_size, customer_name, occasion')
      .eq('organization_id', organization.id).eq('service_date', date).in('status', ['pending', 'confirmed', 'seated', 'completed']).not('table_id', 'is', null),
  ])

  return (
    <div data-wide className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Mesas</h1>
        <p className="text-sm text-muted-foreground">Zonas, mesas y su lugar en el plano. Arrastra las mesas para acomodarlas como están en el piso.</p>
      </div>
      <MesasClient
        date={date}
        today={today}
        zones={zones ?? []}
        tables={(tables ?? []).map(t => ({ ...t, min_spend: Number(t.min_spend), pos_x: Number(t.pos_x), pos_y: Number(t.pos_y) }))}
        reservations={res ?? []}
      />
    </div>
  )
}

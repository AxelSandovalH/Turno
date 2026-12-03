import { createServiceClient } from '@/lib/supabase/service'
import { requireVenue } from '@/lib/venue/admin'
import { CarteleraClient } from './cartelera-client'

export const dynamic = 'force-dynamic'

export default async function CarteleraPage() {
  const { organization, tz } = await requireVenue()
  const db = createServiceClient()
  const { data: events } = await db.from('events')
    .select('id, slug, title, title_en, subtitle, genre, description, description_en, event_date, ends_at, price, is_open, image_url, lineup')
    .eq('organization_id', organization.id).eq('kind', 'night').order('event_date')
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Cartelera</h1>
        <p className="text-sm text-muted-foreground">Las noches especiales y su line-up. Aparecen en tu sitio y en el calendario de reservas; una noche especial abre aunque ese día normalmente cierres.</p>
      </div>
      <CarteleraClient orgId={organization.id} tz={tz} events={(events ?? []).map(e => ({ ...e, price: Number(e.price) }))} />
    </div>
  )
}

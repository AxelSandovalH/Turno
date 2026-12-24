import { createServiceClient } from '@/lib/supabase/service'
import { experiencePreflight, loadExperienceOrg } from '@/lib/experiences'
import { json } from '@/lib/venue/cors'

export const OPTIONS = experiencePreflight

/** Próximas experiencias de un negocio para su sitio. Sin datos de clientes. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const db = createServiceClient()
  const org = await loadExperienceOrg(db, slug)
  if (!org) return json(req, { error: 'Not found' }, { status: 404 })

  const { data: events } = await db.from('events')
    .select('id, slug, title, description, location, event_date, price, capacity, image_url, tag, time_label, includes, deposit_pct, external_seats, balance_due_date, notes')
    .eq('organization_id', org.id).eq('kind', 'experience').eq('is_open', true).gte('event_date', new Date().toISOString()).order('event_date')
  const ids = (events ?? []).map(e => e.id)
  const { data: regs } = ids.length
    ? await db.from('event_registrations').select('event_id, quantity, status, created_at').in('event_id', ids).in('status', ['paid', 'pending'])
    : { data: [] }
  const hold = Date.now() - 31 * 60_000
  const taken = new Map<string, number>()
  for (const r of regs ?? []) {
    if (r.status === 'pending' && new Date(r.created_at).getTime() < hold) continue
    taken.set(r.event_id, (taken.get(r.event_id) ?? 0) + r.quantity)
  }

  return json(req, {
    currency: org.currency,
    experiences: (events ?? []).map(e => ({
      id: e.slug, name: e.title, desc: e.description ?? '', place: e.location ?? '', date: e.event_date.slice(0, 10), time: e.time_label ?? '',
      price: Number(e.price), capacity: e.capacity, booked: (taken.get(e.id) ?? 0) + e.external_seats, img: e.image_url ?? '', tag: e.tag ?? '',
      includes: Array.isArray(e.includes) ? e.includes : [], deposit_pct: e.deposit_pct,
      balance_due: e.balance_due_date ?? '', notes: e.notes ?? '',
    })),
  }, { origins: org.origins })
}

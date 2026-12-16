import type Stripe from 'stripe'
import type { createServiceClient } from '@/lib/supabase/service'
import { markEventRegistrationPaid } from '@/lib/events-paid'
import { parseVenueSettings } from '@/lib/venue/settings'

type DB = ReturnType<typeof createServiceClient>

/** Negocio dueño de las experiencias, con los orígenes que pueden llamar la API desde su sitio. */
export async function loadExperienceOrg(db: DB, slug: string) {
  const { data } = await db.from('organizations').select('id, name, slug, currency, venue_settings').eq('slug', slug).maybeSingle()
  if (!data) return null
  return { id: data.id as string, name: data.name as string, currency: data.currency === 'usd' ? 'usd' as const : 'mxn' as const, origins: parseVenueSettings(data.venue_settings).allowed_origins ?? [] }
}

/** Webhook de Stripe: la reserva quedó pagada o su sesión caducó. Idempotente y limitado al negocio que firma. */
export async function handleExperienceSession(db: DB, session: Stripe.Checkout.Session, kind: 'completed' | 'expired', orgId: string) {
  const id = session.metadata?.registration_id
  if (!id) return
  const { data: reg } = await db.from('event_registrations').select('id, status').eq('id', id).eq('organization_id', orgId).maybeSingle()
  if (!reg) return
  if (kind === 'completed' && session.payment_status === 'paid') {
    await markEventRegistrationPaid(db, reg.id, (session.amount_total ?? 0) / 100)
  } else if (kind === 'expired' && reg.status === 'pending') {
    await db.from('event_registrations').update({ status: 'cancelled' }).eq('id', reg.id)
  }
}

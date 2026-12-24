import type Stripe from 'stripe'
import type { createServiceClient } from '@/lib/supabase/service'
import { markEventRegistrationPaid, sendExperienceReceipt } from '@/lib/events-paid'
import { sendMessage } from '@/lib/ultramsg'
import { parseVenueSettings } from '@/lib/venue/settings'
import { createServiceClient as serviceClient } from '@/lib/supabase/service'
import { preflight } from '@/lib/venue/cors'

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
    await markEventRegistrationPaid(db, reg.id, (session.amount_total ?? 0) / 100, session.metadata?.lang)
  } else if (kind === 'expired' && reg.status === 'pending') {
    await db.from('event_registrations').update({ status: 'cancelled' }).eq('id', reg.id)
  }
}

/** Webhook de Stripe: se liquidó el saldo. Idempotente: una reserva ya saldada no se vuelve a avisar. */
export async function handleBalanceSession(db: DB, session: Stripe.Checkout.Session, orgId: string) {
  const id = session.metadata?.registration_id
  if (!id || session.payment_status !== 'paid') return
  const { data: reg } = await db.from('event_registrations').select('id, total').eq('id', id).eq('organization_id', orgId).eq('status', 'paid').maybeSingle()
  if (!reg) return
  const { data: done } = await db.from('event_registrations').update({ amount: reg.total })
    .eq('id', reg.id).lt('amount', reg.total).select('full_name, code').maybeSingle()
  if (!done) { console.error('[experiences] saldo cobrado en una reserva ya pagada, revisar reembolso', session.id); return }
  const { data: org } = await db.from('organizations').select('whatsapp_number, ultramsg_instance, ultramsg_token').eq('id', orgId).maybeSingle()
  if (org?.whatsapp_number) {
    await sendMessage(`${org.whatsapp_number}@c.us`, `💰 *Saldo liquidado*\n👤 ${done.full_name}\n🎟️ ${done.code}`,
      { instance: org.ultramsg_instance, token: org.ultramsg_token }).catch(err => console.error('[experiences] aviso de saldo falló', err))
  }
  await sendExperienceReceipt(db, reg.id, Number(reg.total), session.metadata?.lang)
}

/** Preflight CORS: necesita los orígenes del negocio; sin ellos el navegador bloquea login, panel y reservas. */
export async function experiencePreflight(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const org = await loadExperienceOrg(serviceClient(), (await params).slug)
  return preflight(req, org?.origins)
}

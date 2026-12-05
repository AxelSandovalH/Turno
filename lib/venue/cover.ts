import type Stripe from 'stripe'
import type { createServiceClient } from '@/lib/supabase/service'
import { stripeFor } from '@/lib/org-stripe'
import { notifyReservation } from './reservations'

type DB = ReturnType<typeof createServiceClient>

/**
 * Cover de una noche especial de la cartelera (p. ej. Año Nuevo). Si la noche tiene precio, la reserva en línea
 * aparta la mesa como 'pending' y se paga en Stripe (la cuenta propia del negocio si la configuró). Al pagarse
 * queda confirmada; si el pago caduca, se libera la mesa.
 */
export async function startCoverCheckout(db: DB, r: {
  id: string; token: string; code: string; orgId: string; orgName: string; amount: number; currency: string; party: number
  email: string | null; lang: 'es' | 'en'; date: string; eventTitle: string; siteUrl: string | null
}): Promise<string> {
  const stripe = await stripeFor(r.orgId)
  const passBase = process.env.VENUE_PASS_BASE_URL ?? (r.siteUrl ? `${r.siteUrl}/pase` : null)
  if (!passBase) throw new Error('VENUE_PASS_BASE_URL no configurada')
  const en = r.lang === 'en'
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    ...(r.email ? { customer_email: r.email } : {}),
    locale: en ? 'en' : 'es',
    line_items: [{
      quantity: r.party,
      price_data: {
        currency: r.currency.toLowerCase(),
        unit_amount: Math.round((r.amount / r.party) * 100),
        product_data: { name: `${r.eventTitle} · ${r.orgName}`, description: en ? `Cover per guest · ${r.date} · ${r.code}` : `Cover por persona · ${r.date} · ${r.code}` },
      },
    }],
    // Stripe pide mínimo 30 minutos: es lo que se sostiene la mesa mientras se paga
    expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    success_url: `${passBase}/${r.token}?nueva=1&pago=ok`,
    cancel_url: `${passBase}/${r.token}?pago=cancelado`,
    metadata: { type: 'venue_cover', reservation_id: r.id, organization_id: r.orgId },
  })
  await db.from('reservations').update({ stripe_session_id: session.id }).eq('id', r.id)
  if (!session.url) throw new Error('Stripe no devolvió la liga de pago')
  return session.url
}

/** Webhook: cover pagado → la reserva queda confirmada y se avisa al cliente y al equipo. */
export async function handleCoverSession(db: DB, session: Stripe.Checkout.Session, kind: 'completed' | 'expired', orgId?: string) {
  const id = session.metadata?.reservation_id
  if (!id) return
  let q = db.from('reservations').select('id, organization_id, status, deposit_status').eq('id', id)
  if (orgId) q = q.eq('organization_id', orgId)
  const { data: r } = await q.maybeSingle()
  if (!r || r.deposit_status !== 'pending') return

  if (kind === 'completed' && session.payment_status === 'paid') {
    await db.from('reservations').update({ deposit_status: 'paid', status: r.status === 'pending' ? 'confirmed' : r.status }).eq('id', r.id)
    await notifyReservation(db, r.id)
  } else if (kind === 'expired') {
    // No se pagó a tiempo: se libera la mesa
    await db.from('reservations').update({ status: 'cancelled', deposit_status: 'none', cancelled_at: new Date().toISOString() }).eq('id', r.id)
  }
}

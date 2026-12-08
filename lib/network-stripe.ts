import type Stripe from 'stripe'
import { createServiceClient } from '@/lib/supabase/service'
import { getOrgStripe } from '@/lib/org-stripe'
import { siteForSource, type Network } from '@/lib/network'

/** Marca de las filas leídas de Stripe: si el sitio después avisa con más datos, su aviso las reemplaza. */
export const STRIPE_IMPORT_NOTE = 'Importado de Stripe'
const DAYS_BACK = 90
const MAX_SESSIONS = 1000

const meta = (m: Stripe.Metadata | null, ...keys: string[]) => keys.map(k => m?.[k]?.trim()).find(Boolean) ?? null

/** De qué sitio es un cobro: lo que diga su metadata o, si no, el dominio al que Stripe regresa al cliente. */
function sourceOf(network: Network, s: Stripe.Checkout.Session): string | null {
  const candidates = [meta(s.metadata, 'source', 'site'), s.success_url, s.cancel_url]
  for (const c of candidates) {
    if (!c) continue
    let host = c
    try { host = new URL(c).hostname } catch { /* no era un link */ }
    const site = siteForSource(network, host)
    if (site) return site.domain
  }
  return null
}

/** Fila de web_bookings para un cobro, o null si no es de un sitio (p. ej. los anticipos del propio Turno). */
export function sessionToRow(network: Network, organizationId: string, s: Stripe.Checkout.Session) {
  // Los cobros que hace Turno (pedidos, anticipos, links) llevan metadata.organization_id o type y ya se registran aparte
  if (s.payment_status !== 'paid' || s.metadata?.organization_id) return null
  const ref = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? s.id
  const source = sourceOf(network, s)
  const date = meta(s.metadata, 'booking_date', 'date')
  const time = meta(s.metadata, 'booking_time', 'time')
  const created = new Date(s.created * 1000)
  const paid = (s.amount_total ?? 0) / 100
  return {
    organization_id: organizationId,
    source: source ?? 'stripe',
    payment_ref: ref,
    service_name: (meta(s.metadata, 'service_name', 'service', 'product') ?? s.line_items?.data?.map(l => l.description).filter(Boolean).join(', ') ?? 'Pago en línea').slice(0, 160) || 'Pago en línea',
    customer_name: s.customer_details?.name?.slice(0, 120) ?? null,
    customer_phone: s.customer_details?.phone?.replace(/\D/g, '') || null,
    customer_email: s.customer_details?.email ?? null,
    booking_date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    booking_time: time && /^(ASAP|\d{2}:\d{2})$/.test(time) ? time : null,
    notes: STRIPE_IMPORT_NOTE,
    currency: s.currency === 'mxn' ? 'mxn' : 'usd',
    paid_amount: paid,
    total_amount: null,
    stripe_url: ref.startsWith('pi_') ? `https://dashboard.stripe.com/payments/${ref}` : null,
    // Lo viejo no se marca como pendiente: ya pasó
    status: Date.now() - created.getTime() < 7 * 86_400_000 ? 'pending' : 'done',
    created_at: created.toISOString(),
  }
}

/** Lee de la cuenta de Stripe del negocio los cobros recientes y agrega los que falten. Solo lee Stripe; no avisa a nadie. */
export async function syncNetworkFromStripe(network: Network, organizationId: string): Promise<{ added: number; unknown: number }> {
  const acct = await getOrgStripe(organizationId)
  if (!acct) throw new Error('Este negocio no tiene su cuenta de Stripe conectada')
  const rows: NonNullable<ReturnType<typeof sessionToRow>>[] = []
  let seen = 0
  for await (const s of acct.client.checkout.sessions.list({ limit: 100, status: 'complete', created: { gte: Math.floor(Date.now() / 1000) - DAYS_BACK * 86_400 }, expand: ['data.line_items'] })) {
    const row = sessionToRow(network, organizationId, s)
    if (row) rows.push(row)
    if (++seen >= MAX_SESSIONS) break
  }
  if (!rows.length) return { added: 0, unknown: 0 }
  // ignoreDuplicates: lo que ya avisó el sitio (mismo pago) no se pisa
  const { data, error } = await createServiceClient().from('web_bookings').upsert(rows, { onConflict: 'organization_id,payment_ref', ignoreDuplicates: true }).select('source')
  if (error) throw new Error(error.message)
  return { added: data?.length ?? 0, unknown: (data ?? []).filter(r => r.source === 'stripe').length }
}

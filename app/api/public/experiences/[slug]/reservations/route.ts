import { parseVenueSettings } from '@/lib/venue/settings'
import { createServiceClient } from '@/lib/supabase/service'
import { getOrgStripe } from '@/lib/org-stripe'
import { experiencePreflight, loadExperienceOrg } from '@/lib/experiences'
import { json } from '@/lib/venue/cors'

export const OPTIONS = experiencePreflight

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

// Freno simple contra abuso por instancia: 8 intentos por IP cada 10 minutos
const hits = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter(t => now - t < 10 * 60_000)
  list.push(now); hits.set(ip, list)
  return list.length > 8
}

/** Reserva desde el sitio del negocio: aparta los lugares y devuelve la liga de Stripe Checkout de SU cuenta. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const db = createServiceClient()
  const org = await loadExperienceOrg(db, slug)
  if (!org) return json(req, { error: 'Not found' }, { status: 404 })
  const origins = org.origins
  const fail = (error: string, status: number) => json(req, { error }, { status, origins })

  if (limited(req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local')) return fail('Demasiados intentos, espera unos minutos', 429)
  // El regreso del pago solo puede ser a un sitio declarado por el negocio
  const origin = req.headers.get('origin')
  if (!origin || !origins.includes(origin)) return fail('Origen no permitido', 403)

  const b = await req.json().catch(() => null)
  if (!b) return fail('Solicitud inválida', 400)
  const name = clean(b.name, 120)
  const email = clean(b.email, 160).toLowerCase()
  const phone = clean(b.phone, 30).replace(/[^\d+]/g, '')
  if (name.length < 3) return fail('Escribe tu nombre completo', 400)
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Escribe un correo válido', 400)
  if (phone.replace(/\D/g, '').length < 10) return fail('Escribe un teléfono de 10 dígitos', 400)

  // Nunca con la cuenta de la plataforma. Cobros reales solo si se habilitan de forma explícita.
  const acct = await getOrgStripe(org.id)
  if (!acct) return fail('Los pagos en línea aún no están configurados', 503)
  if (acct.livemode && process.env.EXPERIENCES_ALLOW_LIVE !== '1') return fail('Los cobros reales aún no están habilitados', 503)

  // Pasada la fecha límite del saldo ya no se puede apartar: se paga completo
  let plan = b.plan === 'deposit' ? 'deposit' : 'full'
  const days = parseVenueSettings((await db.from('organizations').select('venue_settings').eq('id', org.id).maybeSingle()).data?.venue_settings).public.balance_days_before
  if (plan === 'deposit' && days) {
    const { data: ev } = await db.from('events').select('event_date').eq('organization_id', org.id).eq('slug', clean(b.experience, 80)).maybeSingle()
    if (ev && new Date(ev.event_date).getTime() - days * 86_400_000 < Date.now()) plan = 'full'
  }

  const { data, error } = await db.rpc('reserve_experience', {
    p_org: org.id, p_slug: clean(b.experience, 80), p_qty: Math.floor(Number(b.qty) || 0),
    p_name: name, p_email: email, p_phone: phone, p_plan: plan,
  })
  const r = Array.isArray(data) ? data[0] : data
  if (error || !r) { console.error('[experiences] no se pudo apartar', error?.message); return fail('No se pudo reservar, intenta de nuevo', 500) }
  if (r.out_status === 'closed') return fail('Esa experiencia ya no está disponible', 409)
  if (r.out_status === 'full') return fail('Ya no hay suficientes lugares', 409)

  try {
    const session = await acct.client.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer_email: email,
      line_items: [{ quantity: 1, price_data: {
        currency: org.currency, unit_amount: Math.round(Number(r.out_due) * 100),
        product_data: { name: `${Number(r.out_due) < Number(r.out_total) ? 'Apartado' : 'Reserva'} · ${org.name}`, description: `Folio ${r.out_code}` },
      } }],
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      success_url: `${origin}/?reserva=ok&folio=${r.out_code}`,
      cancel_url: `${origin}/?reserva=cancelada`,
      metadata: { type: 'experience', registration_id: r.out_id, organization_id: org.id },
    })
    await db.from('event_registrations').update({ stripe_session_id: session.id }).eq('id', r.out_id)
    return json(req, { ok: true, code: r.out_code, checkout_url: session.url }, { status: 201, origins })
  } catch (err) {
    console.error('[experiences] checkout falló', err)
    await db.from('event_registrations').update({ status: 'cancelled' }).eq('id', r.out_id)
    return fail('No se pudo abrir el pago, intenta de nuevo', 502)
  }
}

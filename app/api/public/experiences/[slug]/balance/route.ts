import { createServiceClient } from '@/lib/supabase/service'
import { getOrgStripe } from '@/lib/org-stripe'
import { experiencePreflight, loadExperienceOrg } from '@/lib/experiences'
import { json } from '@/lib/venue/cors'

export const OPTIONS = experiencePreflight

// Freno contra quien quiera adivinar folios: 8 intentos por IP cada 10 minutos
const hits = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter(t => now - t < 10 * 60_000)
  list.push(now); hits.set(ip, list)
  return list.length > 8
}

/** La clienta liquida el saldo de su apartado con su folio y el correo con el que reservó. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const db = createServiceClient()
  const org = await loadExperienceOrg(db, slug)
  if (!org) return json(req, { error: 'Not found' }, { status: 404 })
  const origins = org.origins
  const fail = (error: string, status: number) => json(req, { error }, { status, origins })

  if (limited(req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local')) return fail('Demasiados intentos, espera unos minutos', 429)
  const origin = req.headers.get('origin')
  if (!origin || !origins.includes(origin)) return fail('Origen no permitido', 403)

  const b = await req.json().catch(() => null)
  const code = String(b?.code ?? '').trim().toUpperCase().slice(0, 16)
  const email = String(b?.email ?? '').trim().toLowerCase().slice(0, 160)
  const lang = b?.lang === 'en' ? 'en' : 'es'
  if (!code || !email) return fail('Escribe tu folio y tu correo', 400)

  const { data: reg } = await db.from('event_registrations').select('id, email, total, amount, status, code, balance_session_id')
    .eq('organization_id', org.id).eq('code', code).maybeSingle()
  // Mismo mensaje si el folio no existe o el correo no coincide
  if (!reg || reg.status !== 'paid' || String(reg.email).toLowerCase() !== email) return fail('No encontramos una reserva con ese folio y correo', 404)
  const due = Math.round((Number(reg.total) - Number(reg.amount)) * 100) / 100
  if (!(due > 0)) return fail('Tu reserva ya está pagada por completo', 409)

  const acct = await getOrgStripe(org.id)
  if (!acct) return fail('Los pagos en línea aún no están configurados', 503)
  if (acct.livemode && process.env.EXPERIENCES_ALLOW_LIVE !== '1') return fail('Los cobros reales aún no están habilitados', 503)

  try {
    // Una sola sesión viva por reserva, para que el saldo no se pueda cobrar dos veces
    if (reg.balance_session_id) {
      const prev = await acct.client.checkout.sessions.retrieve(reg.balance_session_id).catch(() => null)
      if (prev?.status === 'open') return json(req, { ok: true, checkout_url: prev.url }, { origins })
      if (prev?.status === 'complete') return fail('Ya recibimos ese pago; en unos minutos verás tu confirmación', 409)
    }
    const session = await acct.client.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer_email: email,
      locale: lang,
      line_items: [{ quantity: 1, price_data: {
        currency: org.currency, unit_amount: Math.round(due * 100),
        product_data: { name: `${lang === 'en' ? 'Balance' : 'Saldo'} · ${org.name}`, description: `${lang === 'en' ? 'Booking code' : 'Folio'} ${reg.code}` },
      } }],
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      success_url: `${origin}/?saldo=ok&folio=${reg.code}`,
      cancel_url: `${origin}/?saldo=cancelado`,
      metadata: { type: 'experience_balance', registration_id: reg.id, organization_id: org.id, lang },
    })
    await db.from('event_registrations').update({ balance_session_id: session.id }).eq('id', reg.id)
    return json(req, { ok: true, checkout_url: session.url }, { status: 201, origins })
  } catch (err) {
    console.error('[experiences] cobro de saldo falló', err)
    return fail('No se pudo abrir el pago, intenta de nuevo', 502)
  }
}

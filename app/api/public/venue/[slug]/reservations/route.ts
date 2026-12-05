import { createServiceClient } from '@/lib/supabase/service'
import { loadVenue } from '@/lib/venue/availability'
import { json, preflight } from '@/lib/venue/cors'
import { createReservation } from '@/lib/venue/reservations'

export const OPTIONS = preflight

// Freno simple contra abuso por instancia: 8 reservas por IP cada 10 minutos
const hits = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now(), win = 10 * 60_000
  const list = (hits.get(ip) ?? []).filter(t => now - t < win)
  list.push(now); hits.set(ip, list)
  return list.length > 8
}

/**
 * IP del visitante. El sitio del venue reserva desde su servidor, así que la plataforma solo ve la IP de ese
 * servidor. Si manda el secreto compartido (VENUE_PROXY_SECRET) se le cree la IP del visitante que reenvía.
 */
function clientIp(req: Request) {
  const secret = process.env.VENUE_PROXY_SECRET
  const forwarded = secret && req.headers.get('x-venue-proxy-key') === secret ? req.headers.get('x-venue-client-ip') : null
  return (forwarded || req.headers.get('x-forwarded-for'))?.split(',')[0]?.trim() || 'local'
}

/** Reserva pública desde el sitio del venue. Responde el código y el token del pase digital. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const db = createServiceClient()
  const venue = await loadVenue(db, slug)
  if (!venue) return json(req, { error: 'Not found' }, { status: 404 })
  const origins = venue.settings.allowed_origins

  if (limited(clientIp(req))) return json(req, { error: 'Demasiados intentos, espera unos minutos', error_en: 'Too many attempts, please wait a few minutes' }, { status: 429, origins })

  const b = await req.json().catch(() => null)
  if (!b) return json(req, { error: 'Solicitud inválida', error_en: 'Invalid request' }, { status: 400, origins })
  // Campo trampa: los bots lo llenan, las personas no lo ven
  if (b.company) return json(req, { ok: true }, { origins })

  const r = await createReservation(db, venue, {
    date: String(b.date ?? ''), time: String(b.time ?? ''), party: Number(b.party), zone: b.zone ? String(b.zone) : null,
    name: b.name, phone: b.phone, email: b.email, occasion: b.occasion, notes: b.notes, lang: b.lang === 'en' ? 'en' : 'es', source: 'web',
  })
  if (!r.ok) return json(req, { error: r.error, error_en: r.error_en }, { status: r.status, origins })
  return json(req, { ok: true, code: r.code, token: r.token, status: r.status, zone: r.zone, ...(r.checkout_url ? { checkout_url: r.checkout_url } : {}) }, { status: 201, origins })
}

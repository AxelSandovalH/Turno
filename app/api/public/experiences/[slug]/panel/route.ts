import { createServiceClient } from '@/lib/supabase/service'
import { experiencePreflight, loadExperienceOrg } from '@/lib/experiences'
import { getOrgStripe } from '@/lib/org-stripe'
import { panelUser } from '@/lib/experiences-auth'
import { json } from '@/lib/venue/cors'

export const OPTIONS = experiencePreflight

type Ctx = { params: Promise<{ slug: string }> }
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)

async function guard(req: Request, ctx: Ctx) {
  const { slug } = await ctx.params
  const db = createServiceClient()
  const org = await loadExperienceOrg(db, slug)
  if (!org) return { error: json(req, { error: 'Not found' }, { status: 404 }) } as const
  const who = await panelUser(db, req, org.id)
  if (who !== 'ok') return { error: json(req, { error: 'Inicia sesión' }, { status: who === 'anon' ? 401 : 403, origins: org.origins }) } as const
  return { db, org } as const
}

/** Datos del panel: experiencias y reservas del negocio. */
export async function GET(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx)
  if ('error' in g) return g.error
  const { db, org } = g

  const { data: events } = await db.from('events').select('id, slug, title, location, event_date, price, capacity, external_seats, is_open')
    .eq('organization_id', org.id).eq('kind', 'experience').order('event_date')
  const ids = (events ?? []).map(e => e.id)
  const { data: regs } = ids.length
    ? await db.from('event_registrations').select('id, event_id, code, full_name, email, phone, quantity, total, amount, status, checked_in_at, created_at')
      .eq('organization_id', org.id).in('event_id', ids).in('status', ['paid', 'pending']).order('created_at', { ascending: false }).limit(1000)
    : { data: [] }
  const hold = Date.now() - 31 * 60_000
  const live = (regs ?? []).filter(r => r.status === 'paid' || new Date(r.created_at).getTime() >= hold)

  return json(req, {
    // Las ocultas sin reservas no estorban en el panel
    experiences: (events ?? []).filter(e => e.is_open || live.some(r => r.event_id === e.id)).map(e => ({
      id: e.id, name: e.title, place: e.location ?? '', date: e.event_date.slice(0, 10), price: Number(e.price), capacity: e.capacity ?? 0,
      external: e.external_seats,
      booked: e.external_seats + live.filter(r => r.event_id === e.id).reduce((n, r) => n + r.quantity, 0),
    })),
    bookings: live.map(r => ({
      code: r.code ?? '', expId: r.event_id, name: r.full_name, email: r.email ?? '', phone: r.phone, qty: r.quantity,
      total: Number(r.total ?? r.amount ?? 0), paid: r.status === 'paid' ? Number(r.amount ?? 0) : 0, checkedIn: !!r.checked_in_at,
    })),
  }, { origins: org.origins })
}

/** Acciones del panel: marcar saldo pagado, registrar llegada, ajustar lugares y publicar experiencias. */
export async function POST(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx)
  if ('error' in g) return g.error
  const { db, org } = g
  const origins = org.origins
  const fail = (error: string, status = 400) => json(req, { error }, { status, origins })
  const b = await req.json().catch(() => null)
  if (!b) return fail('Solicitud inválida')

  if (b.op === 'checkin' || b.op === 'paid') {
    const { data: reg } = await db.from('event_registrations').select('id, total, status, balance_session_id').eq('organization_id', org.id).eq('code', clean(b.code, 16)).maybeSingle()
    if (!reg || reg.status !== 'paid') return fail('Esa reserva aún no tiene ningún pago', 409)
    const change = b.op === 'checkin' ? { checked_in_at: new Date().toISOString() } : { amount: reg.total }
    const { error } = await db.from('event_registrations').update(change).eq('id', reg.id)
    if (error) return fail('No se pudo guardar', 500)
    // Si pagó por fuera, se cierra el cobro en línea que hubiera quedado abierto
    if (b.op === 'paid' && reg.balance_session_id) {
      const acct = await getOrgStripe(org.id)
      await acct?.client.checkout.sessions.expire(reg.balance_session_id).catch(() => {})
    }
    return json(req, { ok: true }, { origins })
  }

  // Ajuste manual: cupo total y lugares ya vendidos por otros medios
  if (b.op === 'seats') {
    const capacity = Number(b.capacity), external = Number(b.external)
    if (!Number.isInteger(capacity) || !Number.isInteger(external) || capacity < 1 || capacity > 500 || external < 0 || external > capacity) {
      return fail('Revisa el cupo y los lugares vendidos por fuera')
    }
    const { data, error } = await db.from('events').update({ capacity, external_seats: external })
      .eq('organization_id', org.id).eq('kind', 'experience').eq('id', clean(b.id, 40)).select('id').maybeSingle()
    return error || !data ? fail('No se pudo guardar', 500) : json(req, { ok: true }, { origins })
  }

  if (b.op === 'create') {
    const title = clean(b.name, 120)
    const price = Number(b.price), capacity = Math.floor(Number(b.capacity))
    const day = clean(b.date, 10)
    const when = new Date(`${day}T12:00:00-07:00`)
    if (title.length < 3) return fail('Escribe el nombre de la experiencia')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(when.getTime())) return fail('La fecha no es válida')
    if (!(price > 0) || !(capacity > 0)) return fail('El precio y el cupo deben ser mayores a cero')
    const image = clean(b.img, 300)
    const { error } = await db.from('events').insert({
      organization_id: org.id, kind: 'experience', title, slug: `${slugify(`${org.id.slice(0, 4)}-${title}`)}-${day}`,
      event_date: when.toISOString(), balance_due_date: new Date(when.getTime() - 7 * 86_400_000).toISOString().slice(0, 10), price, capacity, currency: org.currency,
      location: clean(b.place, 200) || null, time_label: clean(b.time, 60) || null, description: clean(b.desc, 500) || null,
      image_url: /^(https:\/\/|assets\/)/.test(image) ? image : null, tag: 'Nueva',
    })
    if (error) return fail(error.code === '23505' ? 'Ya existe una experiencia con ese nombre y fecha' : 'No se pudo publicar', error.code === '23505' ? 409 : 500)
    return json(req, { ok: true }, { status: 201, origins })
  }
  return fail('Acción desconocida')
}

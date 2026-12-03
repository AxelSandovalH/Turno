import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { formatInTimeZone } from 'date-fns-tz'
import { bad, clean, venueApi } from '@/lib/venue/admin'

const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
const okUrl = (u: unknown) => typeof u === 'string' && /^(https?:\/\/|\/)/.test(u) && u.length < 600

/** Cartelera del venue (eventos kind='night'): crear, editar y borrar. No toca las carreras de /evento. */
export async function POST(req: Request) {
  const v = await venueApi()
  if ('error' in v) return v.error
  const orgId = v.organization.id
  const b = await req.json().catch(() => null)
  if (!b) return bad('Solicitud inválida')
  const db = createServiceClient()

  if (b.op === 'delete') {
    const id = clean(b.id, 64)
    await db.from('reservations').update({ event_id: null }).eq('event_id', id).eq('organization_id', orgId)
    const { error } = await db.from('events').delete().eq('id', id).eq('organization_id', orgId).eq('kind', 'night')
    if (error) return bad('No se pudo borrar la noche', 500)
    return NextResponse.json({ ok: true })
  }

  const title = clean(b.title, 120)
  if (title.length < 2) return bad('Escribe el nombre de la noche')
  const start = new Date(String(b.event_date))
  if (isNaN(start.getTime())) return bad('La fecha de inicio no es válida')
  const end = b.ends_at ? new Date(String(b.ends_at)) : null
  if (end && (isNaN(end.getTime()) || end <= start)) return bad('El cierre debe ser después del inicio')
  const price = Number(b.price)
  const lineup = (Array.isArray(b.lineup) ? b.lineup : []).slice(0, 12)
    .map((l: Record<string, unknown>) => ({ name: clean(l.name, 80), role: clean(l.role, 80), time: /^\d{2}:\d{2}$/.test(String(l.time ?? '')) ? String(l.time) : '' }))
    .filter((l: { name: string }) => l.name)

  const row = {
    title, title_en: clean(b.title_en, 120) || null, subtitle: clean(b.subtitle, 160) || null, genre: clean(b.genre, 80) || null,
    description: clean(b.description, 2000) || null, description_en: clean(b.description_en, 2000) || null,
    event_date: start.toISOString(), ends_at: end ? end.toISOString() : null,
    price: Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : 0,
    is_open: b.is_open !== false, lineup, location: clean(b.location, 200) || v.organization.name,
    ...(okUrl(b.image_url) ? { image_url: String(b.image_url) } : b.image_url === null ? { image_url: null } : {}),
  }

  if (b.id) {
    const { data, error } = await db.from('events').update(row).eq('id', clean(b.id, 64)).eq('organization_id', orgId).eq('kind', 'night').select('id, slug').maybeSingle()
    if (error) return bad('No se pudo guardar', 500)
    if (!data) return bad('Noche no encontrada', 404)
    return NextResponse.json({ ok: true, id: data.id, slug: data.slug })
  }

  // slug global único: venue + noche + fecha local del negocio (YYYY-MM-DD)
  const base = [v.organization.slug, slugify(title), formatInTimeZone(start, v.tz, 'yyyy-MM-dd')].filter(Boolean).join('-')
  for (let i = 0; i < 5; i++) {
    const slug = i ? `${base}-${i + 1}` : base
    const { data, error } = await db.from('events').insert({ ...row, organization_id: orgId, kind: 'night', slug, currency: 'mxn' }).select('id, slug').single()
    if (!error) return NextResponse.json({ ok: true, id: data.id, slug: data.slug })
    if (error.code !== '23505') { console.error('[venue] no se pudo crear la noche', error); return bad('No se pudo crear la noche', 500) }
  }
  return bad('No se pudo generar un identificador único, cambia el nombre')
}

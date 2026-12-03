import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { bad, clean, venueApi } from '@/lib/venue/admin'

const SHAPES = ['round', 'square', 'lounge', 'bar']
const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
const pct = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(Math.round(n * 100) / 100, 2), 98) : 50 }
const int = (v: unknown, d: number, min: number, max: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : d }

/**
 * Zonas y mesas del venue. Una sola ruta con `op`:
 * zone.save · zone.delete · table.save · table.delete · table.move (posiciones del plano, en lote)
 */
export async function POST(req: Request) {
  const v = await venueApi()
  if ('error' in v) return v.error
  const orgId = v.organization.id
  const b = await req.json().catch(() => null)
  if (!b?.op) return bad('Solicitud inválida')
  const db = createServiceClient()

  if (b.op === 'zone.save') {
    const name = clean(b.name, 60)
    if (name.length < 2) return bad('Escribe el nombre de la zona')
    const row = {
      name, name_en: clean(b.name_en, 60) || null,
      description: clean(b.description, 400) || null, description_en: clean(b.description_en, 400) || null,
      sort_order: int(b.sort_order, 0, 0, 999), is_active: b.is_active !== false, is_bookable: b.is_bookable !== false,
    }
    if (b.id) {
      const { error, data } = await db.from('venue_zones').update(row).eq('id', clean(b.id, 64)).eq('organization_id', orgId).select('id').maybeSingle()
      if (error) return bad('No se pudo guardar la zona', 500)
      if (!data) return bad('Zona no encontrada', 404)
      return NextResponse.json({ ok: true, id: data.id })
    }
    const base = slugify(name) || 'zona'
    for (let i = 0; i < 5; i++) {
      const slug = i ? `${base}-${i + 1}` : base
      const { data, error } = await db.from('venue_zones').insert({ ...row, organization_id: orgId, slug }).select('id').single()
      if (!error) return NextResponse.json({ ok: true, id: data.id })
      if (error.code !== '23505') return bad('No se pudo crear la zona', 500)
    }
    return bad('Ya existe una zona con ese nombre')
  }

  if (b.op === 'zone.delete') {
    const id = clean(b.id, 64)
    const { count } = await db.from('reservations').select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId).eq('zone_id', id).in('status', ['pending', 'confirmed', 'waitlist', 'seated'])
    if (count) return bad('Esta zona tiene reservas abiertas. Desactívala en lugar de borrarla.', 409)
    const { error } = await db.from('venue_zones').delete().eq('id', id).eq('organization_id', orgId)
    if (error) return bad('No se pudo borrar la zona', 500)
    return NextResponse.json({ ok: true })
  }

  if (b.op === 'table.save') {
    const name = clean(b.name, 30)
    if (!name) return bad('Escribe el nombre de la mesa')
    const zoneId = clean(b.zone_id, 64)
    const { data: zone } = await db.from('venue_zones').select('id').eq('id', zoneId).eq('organization_id', orgId).maybeSingle()
    if (!zone) return bad('Elige una zona')
    const min = int(b.min_guests, 1, 1, 60), max = int(b.max_guests, 4, 1, 60)
    if (max < min) return bad('El máximo de personas no puede ser menor al mínimo')
    const spend = Number(b.min_spend)
    const row = {
      zone_id: zone.id, name, min_guests: min, max_guests: max,
      min_spend: Number.isFinite(spend) && spend >= 0 ? Math.round(spend * 100) / 100 : 0,
      shape: SHAPES.includes(b.shape) ? b.shape : 'round', is_active: b.is_active !== false,
      sort_order: int(b.sort_order, 0, 0, 999),
      ...(b.pos_x != null ? { pos_x: pct(b.pos_x) } : {}), ...(b.pos_y != null ? { pos_y: pct(b.pos_y) } : {}),
    }
    const q = b.id
      ? db.from('venue_tables').update(row).eq('id', clean(b.id, 64)).eq('organization_id', orgId).select('id').maybeSingle()
      : db.from('venue_tables').insert({ ...row, organization_id: orgId }).select('id').single()
    const { data, error } = await q
    if (error) return bad(error.code === '23505' ? 'Ya hay una mesa con ese nombre en esa zona' : 'No se pudo guardar la mesa', error.code === '23505' ? 409 : 500)
    if (!data) return bad('Mesa no encontrada', 404)
    return NextResponse.json({ ok: true, id: data.id })
  }

  if (b.op === 'table.delete') {
    const id = clean(b.id, 64)
    const { count } = await db.from('reservations').select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId).eq('table_id', id).in('status', ['pending', 'confirmed', 'seated'])
    if (count) return bad('Esta mesa tiene reservas abiertas. Desactívala en lugar de borrarla.', 409)
    const { error } = await db.from('venue_tables').delete().eq('id', id).eq('organization_id', orgId)
    if (error) return bad('No se pudo borrar la mesa', 500)
    return NextResponse.json({ ok: true })
  }

  if (b.op === 'table.move') {
    const moves = (Array.isArray(b.moves) ? b.moves : []).slice(0, 200)
    for (const m of moves) {
      await db.from('venue_tables').update({ pos_x: pct(m.pos_x), pos_y: pct(m.pos_y) }).eq('id', clean(m.id, 64)).eq('organization_id', orgId)
    }
    return NextResponse.json({ ok: true })
  }

  return bad('Operación no válida')
}

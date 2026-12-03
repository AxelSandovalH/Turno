import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { bad, clean, venueApi } from '@/lib/venue/admin'
import { createReservation } from '@/lib/venue/reservations'

const SOURCES = ['phone', 'walk_in', 'manual', 'whatsapp'] as const

/** El equipo captura una reserva (teléfono, walk-in o manual). Usa la misma asignación de mesa que la web. */
export async function POST(req: Request) {
  const v = await venueApi()
  if ('error' in v) return v.error
  const b = await req.json().catch(() => null)
  if (!b) return bad('Solicitud inválida')
  const source = SOURCES.includes(b.source) ? b.source : 'manual'
  const db = createServiceClient()
  const { data: org } = await db.from('organizations')
    .select('id, name, slug, timezone, venue_settings, business_type, whatsapp_number, ultramsg_instance, ultramsg_token')
    .eq('id', v.organization.id).single()
  const r = await createReservation(db, { org: org!, settings: v.settings, tz: v.tz }, {
    date: clean(b.date, 10), time: clean(b.time, 5), party: Number(b.party), zone: b.zone ? clean(b.zone, 64) : null,
    name: b.name, phone: b.phone, email: b.email, occasion: b.occasion, notes: b.notes,
    lang: b.lang === 'en' ? 'en' : 'es', source, staff: true,
  })
  if (!r.ok) return bad(r.error, r.status)
  // Walk-in: llega en ese momento, entra directo como sentado si obtuvo mesa
  if (source === 'walk_in' && r.status !== 'waitlist') {
    await db.from('reservations').update({ status: 'seated', seated_at: new Date().toISOString() }).eq('id', r.id)
  }
  return NextResponse.json({ ok: true, id: r.id, code: r.code, status: source === 'walk_in' && r.status !== 'waitlist' ? 'seated' : r.status, table: r.table })
}

const FINAL = ['completed', 'no_show', 'cancelled']

/**
 * Cambios del equipo sobre una reserva: estado (confirmar, sentar, completar, no-show, cancelar, reabrir),
 * reasignar mesa y nota interna. Siempre filtrado por la organización de la sesión.
 */
export async function PATCH(req: Request) {
  const v = await venueApi()
  if ('error' in v) return v.error
  const b = await req.json().catch(() => null)
  const id = clean(b?.id, 64)
  if (!id) return bad('Solicitud inválida')
  const db = createServiceClient()
  const { data: r } = await db.from('reservations').select('id, status, table_id, party_size, service_date')
    .eq('id', id).eq('organization_id', v.organization.id).maybeSingle()
  if (!r) return bad('Reserva no encontrada', 404)

  const now = new Date().toISOString()
  let patch: Record<string, unknown> = {}
  switch (b.action) {
    case 'confirm':
      if (!r.table_id) return bad('Asigna una mesa antes de confirmar')
      patch = { status: 'confirmed' }; break
    case 'seat':
      if (!r.table_id) return bad('Asigna una mesa antes de sentar al grupo')
      patch = { status: 'seated', seated_at: now }; break
    case 'complete': patch = { status: 'completed' }; break
    case 'no_show': patch = { status: 'no_show' }; break
    case 'cancel': patch = { status: 'cancelled', cancelled_at: now }; break
    case 'reopen':
      if (!FINAL.includes(r.status)) return bad('La reserva sigue abierta')
      patch = { status: r.table_id ? 'confirmed' : 'waitlist', cancelled_at: null }; break
    case 'note': patch = { internal_notes: clean(b.note, 600) || null }; break
    case 'assign': {
      const tableId = b.table_id ? clean(b.table_id, 64) : null
      if (FINAL.includes(r.status)) return bad('Reabre la reserva antes de asignarle mesa')
      if (!tableId) { patch = { table_id: null, status: r.status === 'seated' ? 'seated' : 'waitlist' }; break }
      const { data: t } = await db.from('venue_tables').select('id, zone_id, name, max_guests, is_active')
        .eq('id', tableId).eq('organization_id', v.organization.id).maybeSingle()
      if (!t || !t.is_active) return bad('Mesa no encontrada', 404)
      patch = { table_id: t.id, zone_id: t.zone_id, ...(r.status === 'waitlist' || r.status === 'pending' ? { status: 'confirmed' } : {}) }
      break
    }
    default: return bad('Acción no válida')
  }

  let { error } = await db.from('reservations').update(patch).eq('id', r.id).eq('organization_id', v.organization.id)
  // Reabrir cuando su mesa ya se dio a otro grupo: vuelve a la lista de espera sin mesa
  if (error?.code === '23505' && b.action === 'reopen') {
    ({ error } = await db.from('reservations').update({ status: 'waitlist', table_id: null, cancelled_at: null }).eq('id', r.id).eq('organization_id', v.organization.id))
    if (!error) return NextResponse.json({ ok: true, note: 'Su mesa ya estaba dada: quedó en lista de espera' })
  }
  if (error) {
    // Índice único: esa mesa ya tiene otra reserva activa esa noche
    if (error.code === '23505') return bad('Esa mesa ya está ocupada esa noche. Elige otra o libera la otra reserva primero.', 409)
    console.error('[venue] no se pudo actualizar la reserva', error)
    return bad('No se pudo guardar', 500)
  }
  return NextResponse.json({ ok: true })
}

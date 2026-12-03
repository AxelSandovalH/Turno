import { NextResponse } from 'next/server'
import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { formatFolio } from '@/lib/events-free'

/** Sorteo: un ganador al azar entre quienes hicieron check-in y aún no han ganado. */
export async function POST(req: Request) {
  const { organization } = await requireOrganization()
  const b = await req.json().catch(() => null)
  if (!b?.event_id) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })

  const db = createServiceClient()
  const { data: ev } = await db.from('events').select('id, folio_prefix').eq('id', String(b.event_id)).eq('organization_id', organization.id).maybeSingle()
  if (!ev?.folio_prefix) return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })

  const { data, error } = await db.rpc('draw_event_winner', { p_event_id: ev.id, p_org_id: organization.id })
  if (error) return NextResponse.json({ error: 'No se pudo sortear' }, { status: 500 })
  const w = (Array.isArray(data) ? data[0] : data) as { out_id: string; out_folio: number; out_name: string } | undefined
  if (!w) return NextResponse.json({ error: 'No hay más personas presentes para sortear' }, { status: 409 })
  return NextResponse.json({ id: w.out_id, folio: formatFolio(ev.folio_prefix, w.out_folio), full_name: w.out_name })
}

import { NextResponse } from 'next/server'
import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { formatFolio, parseFolio } from '@/lib/events-free'

/** Check-in el día del evento: por folio (escrito o escaneado). `undo` lo quita. Solo eventos de la organización. */
export async function POST(req: Request) {
  const { organization } = await requireOrganization()
  const b = await req.json().catch(() => null)
  if (!b?.event_id) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })

  const db = createServiceClient()
  const { data: ev } = await db.from('events').select('id, folio_prefix').eq('id', String(b.event_id)).eq('organization_id', organization.id).maybeSingle()
  if (!ev?.folio_prefix) return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })

  const n = parseFolio(String(b.folio ?? ''), ev.folio_prefix)
  if (!n) return NextResponse.json({ error: 'Folio inválido' }, { status: 400 })

  const { data: reg } = await db.from('event_registrations').select('id, full_name, party_size, checked_in_at, status')
    .eq('event_id', ev.id).eq('folio', n).maybeSingle()
  if (!reg || reg.status === 'cancelled') return NextResponse.json({ error: `No existe el folio ${formatFolio(ev.folio_prefix, n)}` }, { status: 404 })

  const folio = formatFolio(ev.folio_prefix, n)
  if (b.undo) {
    await db.from('event_registrations').update({ checked_in_at: null }).eq('id', reg.id)
    return NextResponse.json({ ok: true, id: reg.id, folio, full_name: reg.full_name, checked_in_at: null })
  }
  if (reg.checked_in_at) return NextResponse.json({ ok: true, already: true, id: reg.id, folio, full_name: reg.full_name, party_size: reg.party_size, checked_in_at: reg.checked_in_at })

  const at = new Date().toISOString()
  await db.from('event_registrations').update({ checked_in_at: at }).eq('id', reg.id)
  return NextResponse.json({ ok: true, id: reg.id, folio, full_name: reg.full_name, party_size: reg.party_size, checked_in_at: at })
}

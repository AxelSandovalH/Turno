import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { hasWhatsapp } from '@/lib/ultramsg'
import { cleanMxPhone, formatFolio } from '@/lib/events-free'
import { sendFreeConfirmation } from '@/lib/events-free-send'

const clean = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max)

/** Registro público a un evento gratuito con folio. No devuelve datos de otras personas. */
export async function POST(req: Request) {
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })

  const full_name = clean(b.full_name, 120)
  const phone = cleanMxPhone(String(b.phone ?? ''))
  const party = Number(b.party_size)
  const consent = b.whatsapp_consent === true
  if (full_name.length < 5 || !full_name.includes(' ')) return NextResponse.json({ error: 'Escribe tu nombre completo' }, { status: 400 })
  if (!phone) return NextResponse.json({ error: 'Escribe tu WhatsApp a 10 dígitos' }, { status: 400 })
  if (!Number.isInteger(party) || party < 1 || party > 5) return NextResponse.json({ error: 'Elige de 1 a 5 personas' }, { status: 400 })

  const db = createServiceClient()
  const { data: ev } = await db.from('events').select('id, organization_id, title, event_date, location, folio_prefix, schedule_note, entry_note, raffle_note, maps_url')
    .eq('slug', clean(b.slug, 80)).not('folio_prefix', 'is', null).maybeSingle()
  if (!ev) return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })

  const { data: org } = await db.from('organizations').select('ultramsg_instance, ultramsg_token').eq('id', ev.organization_id).maybeSingle()
  const creds = { instance: org?.ultramsg_instance || process.env.ULTRAMSG_INSTANCE, token: org?.ultramsg_token || process.env.ULTRAMSG_TOKEN }
  // Evita que llenen el cupo con números inventados; si no se puede comprobar, se deja pasar
  if (creds.instance && creds.token && (await hasWhatsapp(`521${phone}`, creds)) === false) {
    return NextResponse.json({ error: 'Ese número no tiene WhatsApp. Revisa que esté bien escrito.' }, { status: 400 })
  }

  const { data, error } = await db.rpc('register_free_event', { p_slug: clean(b.slug, 80), p_full_name: full_name, p_phone: phone, p_party_size: party, p_consent: consent })
  const row = (Array.isArray(data) ? data[0] : data) as { out_status: string; out_id: string | null; out_folio: number | null; out_spots: number | null } | null
  if (error || !row) {
    // Dos envíos simultáneos del mismo número chocan con el índice único
    if (error?.code === '23505') return NextResponse.json({ error: 'Este WhatsApp ya está registrado.' }, { status: 409 })
    console.error('[free-register] falló', error)
    return NextResponse.json({ error: 'No se pudo registrar, intenta de nuevo' }, { status: 500 })
  }
  switch (row.out_status) {
    case 'duplicate': return NextResponse.json({ error: 'Este WhatsApp ya está registrado. Revisa tus mensajes: ahí está tu folio.' }, { status: 409 })
    case 'full': return NextResponse.json({ error: row.out_spots ? `Solo quedan ${row.out_spots} lugares. Registra menos personas.` : 'Cupo lleno', full: !row.out_spots, spotsLeft: row.out_spots ?? 0 }, { status: 409 })
    case 'closed': return NextResponse.json({ error: 'El registro está cerrado' }, { status: 400 })
    case 'not_found': return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })
  }

  const folio = formatFolio(ev.folio_prefix!, row.out_folio!)
  if (consent) await sendFreeConfirmation(db, { id: row.out_id!, full_name, phone, party_size: party, folio }, ev, creds)
  return NextResponse.json({ ok: true, folio, firstName: full_name.split(' ')[0], whatsapp: consent })
}

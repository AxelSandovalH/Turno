import { NextResponse } from 'next/server'
import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { sendMessage } from '@/lib/ultramsg'
import { chatIdFor, formatFolio, reminderText, reminderTimes, ultramsgOk } from '@/lib/events-free'

export const maxDuration = 120

// Lote por llamada: el panel repite la llamada hasta que no quede nadie
const BATCH = 80

/**
 * Manda ya el recordatorio del evento (el mismo que saldría solo) a quien aceptó WhatsApp y aún no lo recibe.
 * Marca los envíos para que el cron no los repita.
 */
export async function POST(req: Request) {
  const { organization } = await requireOrganization()
  const b = await req.json().catch(() => null)
  if (!b?.event_id) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })

  const db = createServiceClient()
  const { data: ev } = await db.from('events')
    .select('id, title, event_date, location, folio_prefix, schedule_note, entry_note, raffle_note, maps_url, organizations(ultramsg_instance, ultramsg_token)')
    .eq('id', String(b.event_id)).eq('organization_id', organization.id).maybeSingle()
  if (!ev?.folio_prefix) return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })
  if (new Date(ev.event_date).getTime() < Date.now()) return NextResponse.json({ error: 'El evento ya empezó' }, { status: 400 })

  const org = (Array.isArray(ev.organizations) ? ev.organizations[0] : ev.organizations) as { ultramsg_instance: string | null; ultramsg_token: string | null } | null
  const creds = { instance: org?.ultramsg_instance, token: org?.ultramsg_token }
  const kind = reminderTimes(ev.event_date).secondKind

  const pending = () => db.from('event_registrations')
    .select('id, full_name, phone, folio', { count: 'exact' })
    .eq('event_id', ev.id).eq('organization_id', organization.id)
    .not('folio', 'is', null).neq('status', 'cancelled').eq('whatsapp_consent', true).is('reminder_morning_at', null)

  const { data } = await pending().order('folio').limit(BATCH)
  let sent = 0, failed = 0
  for (const r of data ?? []) {
    const out = await sendMessage(chatIdFor(r.phone), reminderText(kind, r.full_name, formatFolio(ev.folio_prefix, r.folio!), ev), creds).catch(e => ({ error: String(e) }))
    if (ultramsgOk(out)) {
      const at = new Date().toISOString()
      await db.from('event_registrations').update({ reminder_morning_at: at, reminder_day_before_at: at }).eq('id', r.id)
      sent++
    } else { failed++; console.error('[remind-now] no enviado', r.folio, out) }
  }
  const { count } = await pending().limit(1)
  return NextResponse.json({ ok: true, sent, failed, remaining: count ?? 0 })
}

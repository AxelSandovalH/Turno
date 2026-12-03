import type { NextApiRequest, NextApiResponse } from 'next'
import { createServiceClient } from '@/lib/supabase/service'
import { sendMessage } from '@/lib/ultramsg'
import { chatIdFor, formatFolio, reminderText, reminderTimes, ultramsgOk } from '@/lib/events-free'
import { sendFreeConfirmation } from '@/lib/events-free-send'

export const config = { maxDuration: 300 }

// Tope por corrida para no pasarse del tiempo; lo que falte sale en la siguiente (cada 15 min)
const MAX_PER_RUN = 250

/**
 * Eventos gratuitos con folio: reintenta confirmaciones que no salieron y manda los recordatorios
 * del día anterior (10:00) y de la noche anterior (20:00) o la mañana del evento (8:00), según la hora de inicio. Solo a quien aceptó recibir WhatsApp.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end()
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorized' })

  const db = createServiceClient()
  const now = new Date()
  const { data: events, error } = await db.from('events')
    .select('id, organization_id, title, event_date, location, folio_prefix, schedule_note, entry_note, raffle_note, maps_url, organizations(ultramsg_instance, ultramsg_token)')
    .not('folio_prefix', 'is', null).gt('event_date', now.toISOString())
  if (error) return res.status(500).json({ error: error.message })

  let budget = MAX_PER_RUN
  const sent = { confirmations: 0, day_before: 0, night: 0, morning: 0, failed: 0 }

  for (const ev of events ?? []) {
    const org = (Array.isArray(ev.organizations) ? ev.organizations[0] : ev.organizations) as { ultramsg_instance: string | null; ultramsg_token: string | null } | null
    const creds = { instance: org?.ultramsg_instance, token: org?.ultramsg_token }
    const times = reminderTimes(ev.event_date)
    const base = () => db.from('event_registrations').select('id, full_name, phone, folio, party_size')
      .eq('event_id', ev.id).not('folio', 'is', null).neq('status', 'cancelled').eq('whatsapp_consent', true)

    // 1) Confirmaciones pendientes (falló el envío al registrarse): de 2 min a 24 h de antigüedad
    if (budget > 0) {
      const { data } = await base().is('confirmation_sent_at', null).lt('created_at', new Date(now.getTime() - 2 * 60_000).toISOString()).gt('created_at', new Date(now.getTime() - 24 * 3600_000).toISOString()).order('folio').limit(budget)
      for (const r of data ?? []) {
        await sendFreeConfirmation(db, { ...r, folio: formatFolio(ev.folio_prefix!, r.folio!) }, ev, creds)
        sent.confirmations++; budget--
      }
    }

    // 2) Recordatorios: el más reciente que ya toca. Quien se registró después de la hora del recordatorio no lo recibe.
    // El segundo (noche anterior o mañana del evento) usa la columna reminder_morning_at
    const due = now >= times.second ? { kind: times.secondKind, col: 'reminder_morning_at', at: times.second }
      : now >= times.dayBefore ? { kind: 'day_before' as const, col: 'reminder_day_before_at', at: times.dayBefore }
      : null
    if (!due || budget <= 0) continue
    const { data } = await base().is(due.col, null).lt('created_at', due.at.toISOString()).order('folio').limit(budget)
    for (const r of data ?? []) {
      budget--
      const out = await sendMessage(chatIdFor(r.phone), reminderText(due.kind, r.full_name, formatFolio(ev.folio_prefix!, r.folio!), ev), creds).catch(e => ({ error: String(e) }))
      if (ultramsgOk(out)) {
        // Si ya va el de la mañana, el del día anterior se da por cubierto
        await db.from('event_registrations').update(due.kind !== 'day_before'
          ? { reminder_morning_at: now.toISOString(), reminder_day_before_at: now.toISOString() }
          : { reminder_day_before_at: now.toISOString() }).eq('id', r.id)
        sent[due.kind]++
      } else {
        sent.failed++
        console.error('[event-reminders] no enviado', r.folio, out)
      }
    }
  }

  return res.status(200).json(sent)
}

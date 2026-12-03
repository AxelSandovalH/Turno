import { sendImage, sendMessage, type UltramsgCreds } from '@/lib/ultramsg'
import type { createServiceClient } from '@/lib/supabase/service'
import { chatIdFor, confirmationText, ultramsgOk, type MsgEvent } from '@/lib/events-free'

type Db = ReturnType<typeof createServiceClient>

/** Manda la confirmación con el QR del folio y la marca como enviada. Si falla, el cron la reintenta. */
export async function sendFreeConfirmation(
  db: Db,
  reg: { id: string; full_name: string; phone: string; party_size: number; folio: string },
  ev: MsgEvent,
  creds: UltramsgCreds,
) {
  try {
    const text = confirmationText(reg.full_name, reg.folio, ev, reg.party_size)
    const base = process.env.NEXT_PUBLIC_APP_URL
    const res = base
      ? await sendImage(chatIdFor(reg.phone), `${base}/api/events/qr?code=${encodeURIComponent(reg.folio)}`, text, creds)
      : await sendMessage(chatIdFor(reg.phone), text, creds)
    if (ultramsgOk(res)) await db.from('event_registrations').update({ confirmation_sent_at: new Date().toISOString() }).eq('id', reg.id)
    else console.error('[free-event] confirmación no enviada', reg.folio, res)
  } catch (err) {
    console.error('[free-event] confirmación falló', reg.folio, err)
  }
}

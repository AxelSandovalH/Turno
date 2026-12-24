import { sendMessage } from '@/lib/ultramsg'
import { resend, FROM } from '@/lib/resend'
import { sendExperienceEmail } from '@/lib/experience-email'
import { parseVenueSettings } from '@/lib/venue/settings'
import type { createServiceClient } from '@/lib/supabase/service'

/** Correo de una reserva de experiencia: folio, lo pagado y, si falta, cuándo y dónde liquidarlo. */
export async function sendExperienceReceipt(db: ReturnType<typeof createServiceClient>, regId: string, paid: number, lang?: string) {
  const en = lang === 'en'
  const { data: reg } = await db.from('event_registrations')
    .select('full_name, email, organization_id, code, quantity, total, events(title, event_date, location, time_label, balance_due_date, notes)')
    .eq('id', regId).maybeSingle()
  const ev = (Array.isArray(reg?.events) ? reg?.events[0] : reg?.events) as
    { title: string; event_date: string; location: string | null; time_label: string | null; balance_due_date: string | null; notes: string | null } | undefined
  if (!reg?.email || !reg.code || !ev) return
  const { data: o } = await db.from('organizations').select('name, venue_settings').eq('id', reg.organization_id).maybeSingle()
  const pub = parseVenueSettings(o?.venue_settings).public
  // Las experiencias son en Los Cabos (UTC-7): la hora que ve la clienta es la etiqueta del negocio
  const day = (d: Date) => d.toLocaleDateString(en ? 'en-US' : 'es-MX', { dateStyle: 'full', timeZone: 'America/Mazatlan' })
  // Textos del negocio en inglés (título, indicaciones): venue_settings.public.text_en, con el español como llave
  const tr = (s: string) => (en && pub.text_en?.[s]) || s
  const start = new Date(ev.event_date)
  await sendExperienceEmail({
    business: o?.name ?? 'Reserva', name: reg.full_name, email: reg.email, title: tr(ev.title), lang: en ? 'en' : 'es', place: ev.location,
    when: ev.time_label ? `${day(start)} · ${ev.time_label}` : day(start),
    balanceDue: ev.balance_due_date ? day(new Date(`${ev.balance_due_date}T12:00:00-07:00`)) : undefined,
    payUrl: pub.site_url ? `${pub.site_url}/?saldo=${reg.code}${en ? '&lang=en' : ''}` : undefined,
    notes: ev.notes ? tr(ev.notes) : undefined, policies: (en && pub.policies_en) || pub.policies,
    code: reg.code, qty: reg.quantity ?? 1, total: Number(reg.total ?? paid), paid,
  }, { from: pub.email_from, replyTo: pub.reply_to }).catch(err => console.error('[experiences] correo de confirmación falló', err))
}

/**
 * Una inscripción (o donación) quedó pagada, por Stripe o por Clip: la marca como pagada, avisa al organizador
 * por WhatsApp y manda la confirmación por correo. Es idempotente: si ya estaba pagada no repite nada.
 */
export async function markEventRegistrationPaid(db: ReturnType<typeof createServiceClient>, regId: string, amount: number, lang?: string) {
  const { data: reg } = await db.from('event_registrations').update({ status: 'paid', paid_at: new Date().toISOString(), amount })
    .eq('id', regId).neq('status', 'paid').select('full_name, email, phone, kind, donation_amount, organization_id, code, events(title, event_date, location, kind)').maybeSingle()
  const ev = (Array.isArray(reg?.events) ? reg?.events[0] : reg?.events) as { title: string; event_date: string; location: string | null; kind?: string } | undefined
  if (reg?.organization_id) {
    const { data: org } = await db.from('organizations').select('whatsapp_number, ultramsg_instance, ultramsg_token').eq('id', reg.organization_id).maybeSingle()
    if (org?.whatsapp_number) {
      await sendMessage(
        `${org.whatsapp_number}@c.us`,
        amount > 0
          ? `💰 *${reg.kind === 'donation' ? 'Nueva donación' : 'Nueva inscripción pagada'}*\n🏁 ${ev?.title ?? 'Evento'}\n👤 ${reg.full_name}${reg.phone ? `\n📞 ${reg.phone}` : ''}\n💵 $${amount.toLocaleString('es-MX')} MXN`
          : `🏃 *Nueva inscripción (gratuita)*\n🏁 ${ev?.title ?? 'Evento'}\n👤 ${reg.full_name}${reg.phone ? `\n📞 ${reg.phone}` : ''}`,
        { instance: org.ultramsg_instance, token: org.ultramsg_token }
      ).catch(err => console.error('[events] aviso al organizador falló', err))
    }
  }
  if (reg?.email && ev) {
    const when = new Date(ev.event_date).toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Mexico_City' })
    const isDonation = reg.kind === 'donation'
    const isExperience = ev.kind === 'experience'
    if (isExperience && reg.code) {
      await sendExperienceReceipt(db, regId, amount, lang)
      return
    }
    const money = (n: number) => `$${Number(n).toLocaleString('es-MX')}`
    const extra = Number(reg.donation_amount) > 0 && !isDonation ? `<p>Gracias también por tu donación de <b>${money(reg.donation_amount)}</b>.</p>` : ''
    await resend.emails.send({
      from: FROM, to: reg.email,
      subject: isDonation ? `Gracias por tu donación — ${ev.title}` : `Inscripción confirmada — ${ev.title}`,
      html: isDonation
        ? `<p>¡Hola ${reg.full_name}!</p><p>Recibimos tu donación de <b>${money(reg.donation_amount)}</b> para <b>${ev.title}</b>. ¡Gracias por ayudar!</p>`
        : `<p>¡Hola ${reg.full_name}!</p><p>Tu inscripción a <b>${ev.title}</b> está confirmada${amount > 0 ? ' y pagada' : ''}.</p>${extra}<p><b>Fecha:</b> ${when}<br/>${ev.location ? `<b>Lugar:</b> ${ev.location}` : ''}</p><p>${isExperience ? '¡Nos vemos!' : 'Presenta tu nombre el día del evento para recoger tu paquete. ¡Nos vemos!'}</p>`,
    }).catch(err => console.error('[events] correo de confirmación falló', err))
  }
}

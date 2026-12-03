import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { InscritosClient } from './inscritos-client'
import { FreeEventPanel, type FreeEv, type FreeReg, type Winner } from './free-event-panel'

// El evento con folio más próximo (incluye el de ayer, por si el panel se usa tarde en la noche)
function pickCurrent<T extends { event_date: string }>(list: T[]): T {
  const since = Date.now() - 86400_000
  return list.find(e => new Date(e.event_date).getTime() > since) ?? list[list.length - 1]
}

export default async function InscritosPage() {
  const { organization } = await requireOrganization()
  const db = createServiceClient()
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
  const { data: events } = await db.from('events').select('id, slug, title, price, currency, capacity, event_date, folio_prefix').eq('organization_id', organization.id).order('event_date')

  // Evento gratuito con folio: panel de registrados, check-in y sorteo (el más próximo si hay varios)
  const free = (events ?? []).filter(e => e.folio_prefix)
  if (free.length) {
    const ev = pickCurrent(free)
    const [{ data: regs }, { data: winners }] = await Promise.all([
      db.from('event_registrations').select('id, event_id, full_name, phone, folio, party_size, whatsapp_consent, checked_in_at, confirmation_sent_at, status, created_at')
        .eq('event_id', ev.id).eq('organization_id', organization.id).not('folio', 'is', null).order('folio').limit(5000),
      db.from('event_raffle_winners').select('registration_id, event_id, drawn_at').eq('event_id', ev.id).eq('organization_id', organization.id).order('drawn_at'),
    ])
    return <FreeEventPanel ev={ev as FreeEv} regs={(regs ?? []) as FreeReg[]} winners={(winners ?? []) as Winner[]} baseUrl={baseUrl} />
  }

  const { data: regs } = await db.from('event_registrations').select('id, event_id, full_name, email, phone, birth_date, shirt_size, emergency_name, emergency_phone, package_name, kind, donation_amount, status, amount, paid_at, created_at').eq('organization_id', organization.id).order('created_at', { ascending: false })
  return <InscritosClient events={events ?? []} regs={regs ?? []} baseUrl={baseUrl} />
}

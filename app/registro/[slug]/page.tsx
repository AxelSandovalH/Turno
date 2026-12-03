import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createServiceClient } from '@/lib/supabase/service'
import { eventWhen } from '@/lib/events-free'
import { RegistroForm } from './registro-form'

interface Props { params: Promise<{ slug: string }> }

export const dynamic = 'force-dynamic'

async function getEvent(slug: string) {
  const db = createServiceClient()
  const { data: ev } = await db.from('events').select('id, slug, title, subtitle, description, event_date, location, capacity, image_url, is_open, organizer, schedule_note, entry_note, raffle_note, maps_url, contact_note')
    .eq('slug', slug).not('folio_prefix', 'is', null).maybeSingle()
  if (!ev) return null
  let spotsLeft: number | null = null
  if (ev.capacity) {
    const { data } = await db.from('event_registrations').select('party_size').eq('event_id', ev.id).not('folio', 'is', null).neq('status', 'cancelled')
    spotsLeft = Math.max(ev.capacity - (data ?? []).reduce((s, r) => s + (r.party_size ?? 1), 0), 0)
  }
  return { ev, spotsLeft }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await getEvent((await params).slug)
  if (!found) return { title: 'Registro' }
  const { ev } = found
  return {
    title: `${ev.title} — Registro`,
    description: ev.subtitle ?? undefined,
    openGraph: { title: ev.title, description: ev.subtitle ?? undefined, images: ev.image_url ? [ev.image_url] : undefined },
  }
}

export default async function RegistroPage({ params }: Props) {
  const found = await getEvent((await params).slug)
  if (!found) notFound()
  const { ev, spotsLeft } = found
  const { date, time } = eventWhen(ev.event_date)
  const closed = !ev.is_open || new Date(ev.event_date) < new Date()

  return (
    <main className="min-h-dvh bg-[#0f3d2e] text-white [font-family:-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif]">
      <div className="mx-auto max-w-md px-5 pb-12 pt-8">
        <header className="space-y-3 text-center">
          <p className="text-4xl" aria-hidden>🎄🧸🎅</p>
          <h1 className="text-[2.2rem] font-extrabold leading-[1.05] tracking-tight">{ev.title}</h1>
          {ev.subtitle && <p className="text-[17px] text-white/80">{ev.subtitle}</p>}
          {ev.organizer && <p className="text-sm text-white/60">Organizan: {ev.organizer}</p>}
        </header>

        {ev.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ev.image_url} alt={ev.title} className="mt-6 w-full rounded-2xl object-cover" />
        )}

        <section className="mt-6 space-y-2 rounded-2xl bg-white/10 p-4 text-[15px]">
          <p>📅 <span className="capitalize">{date}</span>{ev.schedule_note ? '' : `, ${time}`}</p>
          {ev.schedule_note && <p>⏰ {ev.schedule_note}</p>}
          {ev.location && <p>📍 {ev.location}{ev.maps_url && <> · <a href={ev.maps_url} target="_blank" rel="noreferrer" className="underline">Ver mapa</a></>}</p>}
          <p>🧸 Inscripción: {ev.entry_note ?? 'un juguete para donar'}. Recibes un gorro de Navidad.</p>
          <p>🎟️ Tu folio es tu boleto para la rifa{ev.raffle_note ? ` de ${ev.raffle_note}` : ''}. Para recibir premio debes estar presente hasta el final.</p>
          {spotsLeft != null && <p>👥 Cupo limitado a {ev.capacity} participantes.</p>}
          {ev.contact_note && <p>💬 Contacto: {ev.contact_note}</p>}
        </section>

        {ev.description && <p className="mt-4 whitespace-pre-line text-[15px] leading-snug text-white/80">{ev.description}</p>}

        <div className="mt-6">
          {closed ? (
            <p className="rounded-2xl bg-white p-6 text-center text-lg font-semibold text-[#b3122e]">El registro está cerrado</p>
          ) : spotsLeft === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-center text-lg font-semibold text-[#b3122e]">Cupo lleno 🎅<br /><span className="text-sm font-normal text-zinc-600">Ya no hay lugares disponibles. ¡Gracias por tu interés!</span></p>
          ) : (
            <RegistroForm slug={ev.slug} spotsLeft={spotsLeft} />
          )}
        </div>
      </div>
    </main>
  )
}

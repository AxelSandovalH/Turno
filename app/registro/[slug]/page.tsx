import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createServiceClient } from '@/lib/supabase/service'
import { TZ } from '@/lib/events-free'
import { EventSlides } from '@/app/carrera/[slug]/event-slides'
import { splitGallery, type GalleryItem } from '@/lib/event-media'

interface Props { params: Promise<{ slug: string }>; searchParams: Promise<{ debug?: string }> }

export const dynamic = 'force-dynamic'

async function getEvent(slug: string) {
  const db = createServiceClient()
  const { data: ev } = await db.from('events')
    .select('id, slug, title, subtitle, description, event_date, location, capacity, image_url, gallery, is_open, organizer, schedule_note, entry_note, raffle_note, maps_url, contact_note, sponsors')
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
  const description = ev.subtitle ?? undefined
  // ?v=commit: WhatsApp y Facebook guardan la vista previa por URL; al cambiar el flyer cambia la URL
  const v = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7)
  // Sin flyer, la vista previa usa el póster del video de fondo
  const preview = ev.image_url ?? splitGallery((Array.isArray(ev.gallery) ? ev.gallery : []) as GalleryItem[]).video?.poster ?? null
  const images = preview ? [{ url: v ? `${preview}?v=${v}` : preview, alt: `Flyer de ${ev.title}` }] : undefined
  return {
    title: `${ev.title} — Registro`,
    description,
    openGraph: { title: ev.title, description, images, url: `/registro/${ev.slug}` },
    twitter: { card: 'summary_large_image', title: ev.title, description, images },
  }
}

/** Registro gratuito con folio, con la misma experiencia por pasos que /carrera/[slug]. */
export default async function RegistroPage({ params, searchParams }: Props) {
  const found = await getEvent((await params).slug)
  if (!found) notFound()
  const { debug } = await searchParams
  const { ev, spotsLeft } = found
  const date = new Date(ev.event_date)
  const when = date.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })
  const time = date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
  const closed = !ev.is_open || date < new Date() || spotsLeft === 0
  const sponsors = (Array.isArray(ev.sponsors) ? ev.sponsors : []) as { name: string; logo: string }[]
  const { photos: gallery, video } = splitGallery((Array.isArray(ev.gallery) ? ev.gallery : []) as GalleryItem[])

  return (
    <EventSlides
      slug={ev.slug} title={ev.title} subtitle={ev.subtitle} organizer={ev.organizer} description={ev.description}
      when={when} time={time} location={ev.location} fromLabel="Gratis" video={video}
      flyer={ev.image_url} gallery={gallery} packages={[{ name: 'Registro', price: 0, label: 'Gratis', kind: 'race' }]}
      closed={closed} raceFull={spotsLeft === 0} currency="mxn" spotsLeft={spotsLeft} cancelado={false} debug={!!debug}
      free={{ schedule: ev.schedule_note, entry: ev.entry_note ?? 'un juguete para donar', raffle: ev.raffle_note, mapsUrl: ev.maps_url, contact: ev.contact_note, capacity: ev.capacity, sponsors: sponsors.filter(s => s?.logo) }}
    />
  )
}

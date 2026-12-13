import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createServiceClient } from '@/lib/supabase/service'
import { EventSlides } from './event-slides'
import { splitGallery, type GalleryItem } from '@/lib/event-media'

interface Pkg { name: string; price: number; includes?: string[]; kind?: 'race' | 'donation' }

export async function getPaidEvent(slug: string) {
  const db = createServiceClient()
  const { data: ev } = await db.from('events').select('id, slug, title, subtitle, description, event_date, location, price, currency, capacity, image_url, is_open, packages, gallery, organizer, folio_prefix').eq('slug', slug).maybeSingle()
  if (!ev) return null
  let spotsLeft: number | null = null
  if (ev.capacity) {
    const { count } = await db.from('event_registrations').select('id', { count: 'exact', head: true }).eq('event_id', ev.id).eq('status', 'paid')
    spotsLeft = Math.max(ev.capacity - (count ?? 0), 0)
  }
  return { ev, spotsLeft }
}

export function paidMetadata({ ev }: PaidEventData): Metadata {
  // Sin flyer, la vista previa usa el póster del video de fondo
  const preview = ev.image_url ?? splitGallery((Array.isArray(ev.gallery) ? ev.gallery : []) as GalleryItem[]).video?.poster
  return {
    title: `${ev.title} — Inscripción`,
    description: ev.subtitle ?? ev.description ?? undefined,
    openGraph: { title: ev.title, description: ev.subtitle ?? undefined, images: preview ? [preview] : undefined },
  }
}

export type PaidEventData = NonNullable<Awaited<ReturnType<typeof getPaidEvent>>>

/** Vista de un evento de pago (checkout). La sirven /carrera/[slug] y, para eventos con video, /registro/[slug]. */
export function PaidEvent({ found, cancelado, debug }: { found: PaidEventData; cancelado?: boolean; debug?: boolean }) {
  const { ev, spotsLeft } = found

  const date = new Date(ev.event_date)
  const when = date.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' })
  const time = date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' })
  const fmt = (n: number) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: ev.currency === 'usd' ? 'USD' : 'MXN', maximumFractionDigits: 0 })
  const packages = ((Array.isArray(ev.packages) ? ev.packages : []) as Pkg[]).filter(p => p?.name && (p.price > 0 || p.kind === 'race'))
  const hasRace = packages.some(p => p.kind !== 'donation')
  const options: Pkg[] = hasRace || packages.length ? packages : [{ name: 'Inscripción', price: Number(ev.price), includes: [] }]
  if (!packages.length) options[0].kind = 'race'
  const racePrices = options.filter(o => o.kind !== 'donation').map(o => o.price)
  const from = racePrices.length ? Math.min(...racePrices) : Math.min(...options.map(o => o.price))
  const hasDonations = options.some(o => o.kind === 'donation')
  // Lugares agotados cierra solo la carrera: las donaciones siguen abiertas
  // Pasada la fecha del evento la carrera cierra, pero las donaciones siguen abiertas mientras el organizador las deje activas
  const racePast = date < new Date()
  const raceFull = spotsLeft === 0 || racePast
  const closed = !ev.is_open || (raceFull && !hasDonations)
  const { photos: gallery, video } = splitGallery((Array.isArray(ev.gallery) ? ev.gallery : []) as GalleryItem[])

  return (
    <EventSlides
      slug={ev.slug} title={ev.title} subtitle={ev.subtitle} organizer={ev.organizer} description={ev.description}
      when={when} time={time} location={ev.location} fromLabel={fmt(from)} video={video}
      flyer={ev.image_url} gallery={gallery} packages={options.map(o => ({ ...o, label: o.price > 0 ? fmt(o.price) : 'Gratis' }))}
      closed={closed} raceFull={raceFull} racePast={racePast} currency={ev.currency} spotsLeft={spotsLeft} cancelado={!!cancelado} debug={!!debug}
    />
  )
}

import { notFound, redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { splitGallery, type GalleryItem } from '@/lib/event-media'
import { PaidEvent, getPaidEvent, paidMetadata } from './paid-event'

interface Props { params: Promise<{ slug: string }>; searchParams: Promise<{ cancelado?: string; debug?: string }> }

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await getPaidEvent((await params).slug)
  return found ? paidMetadata(found) : { title: 'Evento' }
}

export default async function EventPage({ params, searchParams }: Props) {
  const found = await getPaidEvent((await params).slug)
  if (!found) notFound()
  const { cancelado, debug } = await searchParams
  const { ev } = found
  // Los eventos con folio y los de video viven en /registro/[slug]
  const video = splitGallery((Array.isArray(ev.gallery) ? ev.gallery : []) as GalleryItem[]).video
  if (ev.folio_prefix || video) redirect(`/registro/${ev.slug}${cancelado ? '?cancelado=1' : ''}`)
  return <PaidEvent found={found} cancelado={!!cancelado} debug={!!debug} />
}

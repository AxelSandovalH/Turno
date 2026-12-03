import { notFound, redirect } from 'next/navigation'
import { createServiceClient } from '@/lib/supabase/service'
import { isMedicalVertical, staffLabel } from '@/lib/business-type'
import { hasCapability } from '@/lib/profiles/registry'
import { parseVenueSettings } from '@/lib/venue/settings'
import type { Metadata } from 'next'
import { BookingForm } from './booking-form'

interface Props { params: Promise<{ slug: string }>; searchParams: Promise<{ h?: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const db = createServiceClient()
  const { data: org } = await db.from('organizations').select('name').eq('slug', slug).single()
  return { title: org ? `Reservar cita — ${org.name}` : 'Reservar cita' }
}

export default async function BookingPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { h } = await searchParams
  const db = createServiceClient()

  const { data: org } = await db
    .from('organizations')
    .select('id, name, slug, whatsapp_number, address, logo_url, primary_color, business_type, is_active, deposit_enabled, deposit_amount, currency')
    .eq('slug', slug)
    .single()

  if (!org || !org.is_active) notFound()
  // Restaurantes y clubes reservan mesa en su propio sitio, no en la agenda de citas
  if (hasCapability(org.business_type, 'reservations')) {
    const { data } = await db.from('organizations').select('venue_settings').eq('id', org.id).single()
    const site = parseVenueSettings(data?.venue_settings).public.site_url
    if (site && /^https?:\/\/[^/]+$/.test(site)) redirect(`${site}/reservar`)
    notFound()
  }
  // Negocios de eventos (carreras) no tienen agenda: su link público es la página de inscripción del próximo evento
  if (hasCapability(org.business_type, 'events')) {
    const { data: ev } = await db.from('events').select('slug').eq('organization_id', org.id).eq('is_open', true).order('event_date').limit(1).maybeSingle()
    if (ev) redirect(`/carrera/${ev.slug}`)
    notFound()
  }
  // Negocios solo de pedidos no tienen agenda: su link público es el menú (la farmacia tiene ambos)
  if (hasCapability(org.business_type, 'orders') && !hasCapability(org.business_type, 'appointments')) redirect(`/pedir/${org.slug}`)

  const [{ data: servicesRaw }, { data: staff }] = await Promise.all([
    db.from('services')
      .select('id, name, duration_minutes, price, description, image_url')
      .eq('organization_id', org.id)
      .eq('is_active', true)
      .order('name'),
    db.from('staff')
      .select('id, name')
      .eq('organization_id', org.id)
      .eq('is_active', true)
      .order('name'),
  ])

  // Profesionales con servicios limitados (sin filas = hace todos)
  const { data: links } = await db.from('staff_services').select('staff_id, service_id').in('staff_id', (staff ?? []).map(s => s.id))
  const staffServices: Record<string, string[]> = {}
  for (const l of links ?? []) (staffServices[l.staff_id] ??= []).push(l.service_id)

  // Evaluación inicial siempre primero
  const services = (servicesRaw ?? []).sort((a, b) => {
    const aEval = a.name.toLowerCase().includes('evaluación') || a.name.toLowerCase().includes('evaluacion')
    const bEval = b.name.toLowerCase().includes('evaluación') || b.name.toLowerCase().includes('evaluacion')
    if (aEval && !bEval) return -1
    if (!aEval && bEval) return 1
    return 0
  })

  // Limpieza de propiedades: con su link personal (?h=token) el anfitrión ve sus propiedades y no vuelve a escribir sus datos
  const propertyMode = hasCapability(org.business_type, 'properties')
  let host: { name: string; phone: string; properties: { id: string; name: string; zone: string | null }[] } | null = null
  if (propertyMode && h) {
    const { data: c } = await db.from('customers').select('id, name, phone').eq('organization_id', org.id).eq('booking_token', h).maybeSingle()
    if (c) {
      const { data: props } = await db.from('properties').select('id, name, zone').eq('customer_id', c.id).eq('is_active', true).order('name')
      host = { name: c.name ?? '', phone: c.phone, properties: props ?? [] }
    }
  }

  const accent = org.primary_color ?? '#7c3aed'
  const isMedical = isMedicalVertical(org.business_type)
  const ctaLabel = isMedical ? 'Agendar sesión' : propertyMode ? 'Reservar limpieza' : 'Reservar turno'
  const serviceLabel = isMedical ? 'sesión' : 'servicio'
  const staffTitle = staffLabel(org.business_type)
  const pricesFrom = hasCapability(org.business_type, 'variable-pricing')
  const depositAmount = org.deposit_enabled && Number(org.deposit_amount) > 0 ? Number(org.deposit_amount) : null

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <div className="border-b border-zinc-800">
        <div className="max-w-lg mx-auto px-4 py-5 flex items-center gap-3">
          {org.logo_url ? (
            // Alto fijo y ancho según la proporción del logo: los logos horizontales
            // se veían diminutos dentro de un cuadrado de 40px
            <div className="h-20 sm:h-28 rounded-xl overflow-hidden bg-white flex items-center justify-center shrink-0">
              <img src={org.logo_url} alt={org.name} className="h-full w-auto max-w-[220px] sm:max-w-[320px] object-contain rounded-xl" />
            </div>
          ) : (
            <div
              className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl flex items-center justify-center text-lg font-bold"
              style={{ background: `${accent}22`, color: accent }}
            >
              {org.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <p className="font-semibold">{org.name}</p>
            {org.address && <p className="text-xs text-zinc-500">{org.address}</p>}
          </div>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="mb-6">
          <h1 className="text-xl font-semibold">{ctaLabel}</h1>
          <p className="text-sm text-zinc-500 mt-0.5">
            Elige tu {serviceLabel}, fecha y horario. Te contactaremos por WhatsApp para confirmar.
          </p>
        </div>

        <BookingForm
          propertyMode={propertyMode}
          host={host}
          org={{ id: org.id, name: org.name, whatsapp_number: org.whatsapp_number, slug: org.slug }}
          services={services}
          staff={staff ?? []}
          accent={accent}
          ctaLabel={ctaLabel}
          staffTitle={staffTitle}
          pricesFrom={pricesFrom}
          depositAmount={depositAmount}
          staffServices={staffServices}
          currency={org.currency ?? 'mxn'}
        />
      </div>
    </div>
  )
}

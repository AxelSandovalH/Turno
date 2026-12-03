import { redirect } from 'next/navigation'
import { NextResponse } from 'next/server'
import { requireOrganization } from '@/lib/auth'
import { hasCapability } from '@/lib/profiles/registry'
import { parseVenueSettings } from './settings'

/** Panel del venue: exige sesión y el giro con reservas. En páginas redirige; en API usa venueApi(). */
export async function requireVenue() {
  const { organization } = await requireOrganization()
  if (!hasCapability(organization.business_type, 'reservations')) redirect('/appointments')
  const org = organization as typeof organization & { venue_settings?: unknown }
  return { organization, settings: parseVenueSettings(org.venue_settings), tz: organization.timezone || 'America/Mexico_City' }
}

export async function venueApi() {
  const { organization } = await requireOrganization()
  if (!hasCapability(organization.business_type, 'reservations')) {
    return { error: NextResponse.json({ error: 'Tu giro no tiene reservas' }, { status: 403 }) } as const
  }
  const org = organization as typeof organization & { venue_settings?: unknown }
  return { organization, settings: parseVenueSettings(org.venue_settings), tz: organization.timezone || 'America/Mexico_City' } as const
}

export const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

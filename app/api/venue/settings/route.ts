import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { bad, clean, venueApi } from '@/lib/venue/admin'
import { parseVenueSettings } from '@/lib/venue/settings'

const lines = (v: unknown, n = 8) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(x => clean(x, 200)).filter(Boolean).slice(0, n)

/** Configuración del venue (horarios por noche, reglas de reserva y datos públicos del sitio). */
export async function POST(req: Request) {
  const v = await venueApi()
  if ('error' in v) return v.error
  const b = await req.json().catch(() => null)
  if (!b) return bad('Solicitud inválida')

  const HHMM = /^\d{2}:\d{2}$/
  const nights: Record<string, { open: string; close: string; last_seating?: string }> = {}
  for (const [k, n] of Object.entries((b.nights ?? {}) as Record<string, { open?: string; close?: string; last_seating?: string }>)) {
    if (!/^[0-6]$/.test(k) || !n) continue
    if (!HHMM.test(n.open ?? '') || !HHMM.test(n.close ?? '')) return bad('Revisa las horas de apertura y cierre')
    nights[k] = { open: n.open!, close: n.close!, ...(n.last_seating && HHMM.test(n.last_seating) ? { last_seating: n.last_seating } : {}) }
  }
  const origins = lines(b.allowed_origins, 10)
  const badOrigin = origins.find(o => !/^https?:\/\/[^/]+$/.test(o))
  if (badOrigin) return bad(`"${badOrigin}" no es un dominio válido. Usa el formato https://www.tusitio.com, sin / al final`)
  const p = b.public ?? {}
  const lat = Number(p.latitude), lng = Number(p.longitude)

  const merged = parseVenueSettings({
    nights, slot_minutes: b.slot_minutes, max_party: b.max_party, booking_days: b.booking_days,
    auto_confirm: b.auto_confirm !== false, hold_minutes: b.hold_minutes, code_prefix: clean(b.code_prefix, 4).toUpperCase() || undefined,
    allowed_origins: origins, occasions: v.settings.occasions,
    public: {
      // Lo que el formulario no edita (p. ej. site_url) se conserva
      ...v.settings.public,
      tagline: clean(p.tagline, 200) || undefined, tagline_en: clean(p.tagline_en, 200) || undefined,
      whatsapp: clean(p.whatsapp, 20).replace(/\D/g, '') || undefined, instagram: clean(p.instagram, 60).replace(/^@/, '') || undefined,
      maps_url: /^https:\/\//.test(clean(p.maps_url, 400)) ? clean(p.maps_url, 400) : undefined,
      dress_code: clean(p.dress_code, 200) || undefined, dress_code_en: clean(p.dress_code_en, 200) || undefined,
      policies: lines(p.policies), policies_en: lines(p.policies_en),
      ...(Number.isFinite(lat) && lat !== 0 ? { latitude: lat } : {}), ...(Number.isFinite(lng) && lng !== 0 ? { longitude: lng } : {}),
    },
  })
  if (!Object.keys(merged.nights).length) return bad('Activa al menos una noche de la semana')

  const { error } = await createServiceClient().from('organizations').update({ venue_settings: merged }).eq('id', v.organization.id)
  if (error) return bad('No se pudo guardar', 500)
  return NextResponse.json({ ok: true, settings: merged })
}

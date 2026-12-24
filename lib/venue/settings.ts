/**
 * Configuración del giro 'venue' (organizations.venue_settings). Todo lo que cambia por negocio sale de aquí,
 * con valores por defecto sensatos para un restaurante/club que abre en la noche.
 */
export interface VenueNight { open: string; close: string; last_seating?: string }

export interface VenuePublic {
  tagline?: string
  tagline_en?: string
  instagram?: string
  whatsapp?: string
  maps_url?: string
  address?: string
  dress_code?: string
  dress_code_en?: string
  policies?: string[]
  policies_en?: string[]
  /** Traducción al inglés de títulos e indicaciones de experiencias: { 'texto en español': 'English text' } */
  text_en?: Record<string, string>
  latitude?: number
  longitude?: number
  /** Sitio propio del negocio (https://dominio, sin / final): ahí vive su página de reservas */
  site_url?: string
  /** Remitente de los correos del negocio, p. ej. "Mi Club <reservas@miclub.com>". Su dominio debe estar verificado en Resend. */
  email_from?: string
  /** A dónde llegan las respuestas de las clientas */
  reply_to?: string
}

export interface VenueSettings {
  nights: Record<string, VenueNight>
  slot_minutes: number
  max_party: number
  booking_days: number
  auto_confirm: boolean
  hold_minutes: number
  code_prefix: string
  allowed_origins: string[]
  occasions: string[]
  public: VenuePublic
}

const DEFAULTS: VenueSettings = {
  nights: { '5': { open: '19:00', close: '02:00', last_seating: '23:30' }, '6': { open: '19:00', close: '02:00', last_seating: '23:30' } },
  slot_minutes: 30,
  max_party: 12,
  booking_days: 60,
  auto_confirm: true,
  hold_minutes: 30,
  code_prefix: 'RV',
  allowed_origins: [],
  occasions: ['birthday', 'anniversary', 'business', 'celebration'],
  public: {},
}

const HHMM = /^\d{2}:\d{2}$/

export function parseVenueSettings(raw: unknown): VenueSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<VenueSettings>
  const nights: Record<string, VenueNight> = {}
  const srcNights = r.nights && typeof r.nights === 'object' ? r.nights : DEFAULTS.nights
  for (const [k, v] of Object.entries(srcNights)) {
    if (!/^[0-6]$/.test(k) || !v || !HHMM.test(v.open) || !HHMM.test(v.close)) continue
    nights[k] = { open: v.open, close: v.close, last_seating: v.last_seating && HHMM.test(v.last_seating) ? v.last_seating : undefined }
  }
  const int = (v: unknown, d: number, min: number, max: number) => {
    const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : d
  }
  return {
    nights,
    slot_minutes: int(r.slot_minutes, DEFAULTS.slot_minutes, 10, 120),
    max_party: int(r.max_party, DEFAULTS.max_party, 1, 60),
    booking_days: int(r.booking_days, DEFAULTS.booking_days, 1, 365),
    auto_confirm: r.auto_confirm !== false,
    hold_minutes: int(r.hold_minutes, DEFAULTS.hold_minutes, 0, 180),
    code_prefix: typeof r.code_prefix === 'string' && /^[A-Z]{1,4}$/.test(r.code_prefix) ? r.code_prefix : DEFAULTS.code_prefix,
    allowed_origins: Array.isArray(r.allowed_origins) ? r.allowed_origins.filter(o => typeof o === 'string' && /^https?:\/\/[^/]+$/.test(o)) : [],
    occasions: Array.isArray(r.occasions) && r.occasions.length ? r.occasions.filter(o => typeof o === 'string').slice(0, 12) : DEFAULTS.occasions,
    public: r.public && typeof r.public === 'object' ? r.public : {},
  }
}

/** Minutos desde las 00:00. Las horas de madrugada (antes de las 06:00) cuentan como parte de la misma noche (+24 h). */
export function nightMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  const mins = h * 60 + m
  return h < 6 ? mins + 24 * 60 : mins
}

export function minutesToHHMM(mins: number): string {
  const m = ((mins % (24 * 60)) + 24 * 60) % (24 * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Orden cronológico de un line-up: los sets de madrugada (00:00–05:59) van al final de la noche. */
export function byNightTime<T extends { time?: string }>(list: T[]): T[] {
  const key = (t?: string) => (t && /^\d{2}:\d{2}$/.test(t) ? nightMinutes(t) : Infinity)
  return [...list].sort((a, b) => key(a.time) - key(b.time))
}

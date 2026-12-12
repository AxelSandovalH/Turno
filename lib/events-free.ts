/** Eventos gratuitos con folio (flujo /registro/[slug]): formato de folio, fechas y textos de WhatsApp. */

export const TZ = 'America/Mexico_City'
// Manzanillo (Colima) y CDMX están en UTC-6 todo el año desde 2022
const TZ_OFFSET_H = 6

export const formatFolio = (prefix: string, n: number) => `${prefix}-${String(n).padStart(4, '0')}`

/** Acepta "KS-0001", "ks 1", "0001" o "1" y devuelve el número; null si no es un folio de este evento. */
export function parseFolio(input: string, prefix: string): number | null {
  const t = String(input ?? '').trim().toUpperCase().replace(/\s+/g, '')
  const m = t.match(/^(?:([A-Z]{1,5})-?)?(\d{1,6})$/)
  if (!m || (m[1] && m[1] !== prefix)) return null
  const n = Number(m[2])
  return n > 0 ? n : null
}

/** WhatsApp mexicano: exactamente 10 dígitos (se aceptan espacios, guiones o el +52 delante). */
export function cleanMxPhone(raw: string): string | null {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('52')) d = d.slice(2)
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3)
  return /^\d{10}$/.test(d) ? d : null
}

export const chatIdFor = (phone10: string) => `521${phone10}@c.us`

export function eventWhen(iso: string) {
  const d = new Date(iso)
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('es-MX', { ...o, timeZone: TZ })
  // "domingo 20 de diciembre" (sin la coma que pone es-MX)
  const date = `${part({ weekday: 'long' })} ${part({ day: 'numeric' })} de ${part({ month: 'long' })}`
  const time = d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ })
  return { date, time, label: `${date}, ${time}` }
}

/** Medianoche (hora local) del día del evento, en UTC. */
function eventDayStart(eventIso: string): Date {
  const local = new Date(new Date(eventIso).getTime() - TZ_OFFSET_H * 3600_000)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), TZ_OFFSET_H))
}

export type SecondReminder = 'night' | 'morning'

/**
 * Cuándo sale cada recordatorio: el día anterior a las 10:00, y luego la mañana del evento a las 8:00
 * (o 2 h antes). Si eso cae antes de las 7:00 (evento muy temprano), el segundo sale la noche anterior a las 20:00.
 */
export function reminderTimes(eventIso: string): { dayBefore: Date; second: Date; secondKind: SecondReminder } {
  const day = eventDayStart(eventIso).getTime()
  const start = new Date(eventIso).getTime()
  const morning = Math.min(day + 8 * 3600_000, start - 2 * 3600_000)
  const night = morning < day + 7 * 3600_000
  return {
    dayBefore: new Date(day - 14 * 3600_000),
    second: new Date(night ? day - 4 * 3600_000 : morning),
    secondKind: night ? 'night' : 'morning',
  }
}

export interface MsgEvent {
  title: string; event_date: string; location: string | null
  schedule_note?: string | null; entry_note?: string | null; raffle_note?: string | null; maps_url?: string | null
}

const firstName = (name: string) => name.trim().split(/\s+/)[0]
const scheduleLine = (ev: MsgEvent) => ev.schedule_note?.trim() || `Hora: ${eventWhen(ev.event_date).time}.`
const toyLine = (ev: MsgEvent) => `Recuerda llevar ${ev.entry_note?.trim() || 'un juguete para donar'}.`
const placeLines = (ev: MsgEvent) => [ev.location ? `📍 Lugar: ${ev.location}` : '', ev.maps_url ? `🗺️ ${ev.maps_url}` : ''].filter(Boolean)

// Con rifa es la colecta de juguetes (Kilómetros de Sonrisas); sin rifa es una lista de reserva con folio
const hasRaffle = (ev: MsgEvent) => !!ev.raffle_note?.trim()

export function confirmationText(name: string, folio: string, ev: MsgEvent, party: number) {
  const { date } = eventWhen(ev.event_date)
  const partyNote = party > 1 ? ` (registro para ${party} personas)` : ''
  if (!hasRaffle(ev)) {
    return [
      `¡Hola ${firstName(name)}! Ya tienes tu lugar en *${ev.title}* 🪩`,
      ``,
      `Tu folio es *${folio}*${party > 1 ? ` (reserva para ${party} personas)` : ''}. Guárdalo y preséntalo en la entrada el ${date}.`,
      ``,
      `⏰ ${scheduleLine(ev)}`,
      ...placeLines(ev),
      ...(ev.entry_note?.trim() ? [``, `🎟️ ${ev.entry_note.trim()}`] : []),
    ].join('\n')
  }
  return [
    `¡Hola ${firstName(name)}! Ya estás registrado en *${ev.title}* 🎄`,
    ``,
    `Tu folio es *${folio}*${partyNote}: es tu boleto para la rifa${ev.raffle_note ? ` de ${ev.raffle_note.trim()}` : ''}. Guárdalo y preséntalo el ${date}. Para recibir el premio debes estar presente hasta el final del evento.`,
    ``,
    `⏰ ${scheduleLine(ev)}`,
    ...placeLines(ev),
    ``,
    `🧸 ${toyLine(ev)}`,
  ].join('\n')
}

export function reminderText(kind: 'day_before' | SecondReminder, name: string, folio: string, ev: MsgEvent) {
  const { date } = eventWhen(ev.event_date)
  if (!hasRaffle(ev)) {
    const head = kind === 'morning'
      ? `¡Hola ${firstName(name)}! Hoy es *${ev.title}* 🪩`
      : kind === 'night'
        ? `¡Hola ${firstName(name)}! Mañana temprano es *${ev.title}* 🪩 (${date}).`
        : `¡Hola ${firstName(name)}! Mañana, ${date}, es *${ev.title}* 🪩`
    return [
      head,
      ``,
      `🎟️ Tu folio: *${folio}*. Preséntalo en la entrada.`,
      `⏰ ${scheduleLine(ev)}`,
      ...placeLines(ev),
      ...(ev.entry_note?.trim() ? [`ℹ️ ${ev.entry_note.trim()}`] : []),
    ].join('\n')
  }
  const head = kind === 'morning'
    ? `¡Buenos días, ${firstName(name)}! Hoy es *${ev.title}* 🎄`
    : kind === 'night'
      ? `¡Hola ${firstName(name)}! Mañana temprano es *${ev.title}* 🎄 (${date}).`
      : `¡Hola ${firstName(name)}! Mañana, ${date}, es *${ev.title}* 🎄`
  return [
    head,
    ``,
    `🎟️ Tu folio: *${folio}*. Preséntalo al llegar; es tu boleto para la rifa.`,
    `⏰ ${scheduleLine(ev)}`,
    ...placeLines(ev),
    `🧸 ${toyLine(ev)}`,
    ``,
    `Para recibir el premio debes estar presente hasta el final del evento.`,
  ].join('\n')
}

/** UltraMsg responde { sent: "true", id } cuando acepta el mensaje. */
export const ultramsgOk = (res: unknown) => {
  const r = res as { sent?: unknown; error?: unknown } | null
  return !!r && !r.error && (r.sent === 'true' || r.sent === true)
}

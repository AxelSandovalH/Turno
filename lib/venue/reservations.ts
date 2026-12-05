import { randomInt } from 'crypto'
import type { createServiceClient } from '@/lib/supabase/service'
import { sendMessage } from '@/lib/ultramsg'
import { waId } from '@/lib/payment-links'
import { arrivalSlots, bestTable, bookingWindow, isDate, loadFloor, loadNightEvents, nightSchedule, takenTables, type VenueOrg } from './availability'
import type { VenueSettings } from './settings'
import { startCoverCheckout } from './cover'

type DB = ReturnType<typeof createServiceClient>

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
// Sin letras/números que se confunden al dictarlos (0/O, 1/I/L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const makeCode = (prefix: string) => `${prefix}-${Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`

export interface ReservationInput {
  date: string; time: string; party: number; zone?: string | null
  name: string; phone: string; email?: string | null; occasion?: string | null; notes?: string | null; lang?: 'es' | 'en'
  source?: 'web' | 'whatsapp' | 'phone' | 'walk_in' | 'manual'
  /** Captura del equipo desde el panel: no aplica ventana de reserva, horarios de llegada ni máximo de personas en línea */
  staff?: boolean
}

export type CreateResult =
  | { ok: true; id: string; code: string; token: string; status: string; table: string | null; zone: string | null; checkout_url?: string }
  | { ok: false; status: number; error: string; error_en: string }

const fail = (status: number, error: string, error_en: string): CreateResult => ({ ok: false, status, error, error_en })

/** Valida contra el servidor (nunca contra lo que dice el sitio), asigna la mejor mesa y guarda la reserva. */
export async function createReservation(
  db: DB,
  venue: { org: VenueOrg & { whatsapp_number?: string | null; ultramsg_instance?: string | null; ultramsg_token?: string | null }; settings: VenueSettings; tz: string },
  input: ReservationInput,
): Promise<CreateResult> {
  const { org, settings, tz } = venue
  const name = clean(input.name, 120)
  const phone = clean(input.phone, 30).replace(/\D/g, '')
  const email = clean(input.email, 160).toLowerCase()
  const party = Math.floor(Number(input.party))
  const lang = input.lang === 'en' ? 'en' : 'es'

  if (name.length < 3) return fail(400, 'Escribe tu nombre completo', 'Please enter your full name')
  // Un walk-in capturado por el equipo puede llegar sin teléfono
  if (!(input.staff && !phone) && (phone.length < 10 || phone.length > 15)) return fail(400, 'Escribe un teléfono válido (10 dígitos)', 'Please enter a valid phone number')
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, 'El correo no es válido', 'Invalid email address')
  if (!isDate(input.date)) return fail(400, 'Elige una fecha', 'Choose a date')
  if (!Number.isFinite(party) || party < 1) return fail(400, 'Indica cuántas personas', 'Tell us how many guests')
  if (!input.staff && party > settings.max_party) return fail(400, `Para grupos de más de ${settings.max_party} personas escríbenos y armamos tu experiencia`, `For groups larger than ${settings.max_party}, contact us and we will curate your experience`)

  if (!/^\d{2}:\d{2}$/.test(input.time)) return fail(400, 'Elige una hora de llegada', 'Choose an arrival time')
  const win = bookingWindow(settings, tz)
  if (!input.staff && (input.date < win.first || input.date > win.last)) return fail(400, 'Esa fecha no está disponible para reservar', 'That date is not open for booking')

  const events = await loadNightEvents(db, org.id, tz, input.date, input.date)
  const event = events.get(input.date)
  const night = nightSchedule(settings, input.date, event, tz)
  // Noche con cover (p. ej. Año Nuevo): la reserva en línea se paga para quedar confirmada
  const cover = !input.staff && event && Number(event.price) > 0 ? Number(event.price) : 0
  if (!night && !input.staff) return fail(400, 'Esa noche estamos cerrados', 'We are closed that night')
  const slots = night ? arrivalSlots(settings, night, input.date === win.first, win.nowMinutes) : []
  if (!input.staff && !slots.includes(input.time)) return fail(400, 'Ese horario ya no está disponible', 'That time is no longer available')

  const { zones, tables } = await loadFloor(db, org.id)
  const zone = input.zone ? zones.find(z => (z.id === input.zone || z.slug === input.zone) && z.is_bookable) : null
  if (input.zone && !zone) return fail(400, 'Esa zona no está disponible', 'That area is not available')
  const bookable = tables.filter(t => zones.some(z => z.id === t.zone_id && z.is_bookable))

  // Cliente: se reutiliza por teléfono para que el panel vea su historial de visitas
  let customerId: string | null = null
  if (phone) {
    const { data: c } = await db.from('customers').select('id').eq('organization_id', org.id).eq('phone', phone).maybeSingle()
    if (c) customerId = c.id
    else {
      const { data: n } = await db.from('customers').insert({ organization_id: org.id, name, phone, email: email || null }).select('id').maybeSingle()
      customerId = n?.id ?? null
    }
  }

  // Dos personas pueden pedir la última mesa al mismo tiempo: el índice único decide y se intenta con la siguiente
  for (let attempt = 0; attempt < 4; attempt++) {
    const taken = await takenTables(db, org.id, input.date)
    const table = bestTable(bookable, taken, party, zone?.id)[0] ?? null
    const pays = !!table && cover > 0
    const status = table ? (pays || !settings.auto_confirm ? 'pending' : 'confirmed') : 'waitlist'
    const row = {
      organization_id: org.id, code: makeCode(settings.code_prefix), event_id: event?.id ?? null,
      zone_id: table?.zone_id ?? zone?.id ?? null, table_id: table?.id ?? null,
      service_date: input.date, arrival_time: input.time, party_size: party, customer_id: customerId,
      customer_name: name, customer_phone: phone, customer_email: email || null,
      occasion: clean(input.occasion, 40) || null, notes: clean(input.notes, 500) || null, lang, status, source: input.source ?? 'web',
      ...(pays ? { deposit_amount: cover * party, deposit_status: 'pending' } : {}),
    }
    const { data, error } = await db.from('reservations').insert(row).select('id, code, public_token, status').single()
    if (error) {
      if (error.code === '23505') continue // mesa tomada o código repetido: se reintenta
      console.error('[venue] no se pudo guardar la reserva', error)
      return fail(500, 'No pudimos guardar tu reserva, intenta de nuevo', 'We could not save your reservation, please try again')
    }
    const zoneName = zones.find(z => z.id === row.zone_id)?.name ?? null
    if (pays) {
      // Se avisa hasta que se pague (webhook); si no se puede abrir el pago, la mesa se libera
      try {
        const checkout_url = await startCoverCheckout(db, {
          id: data.id, token: data.public_token, code: data.code, orgId: org.id, orgName: org.name, amount: cover * party,
          currency: event!.currency || 'mxn', party, email: email || null, lang, date: input.date,
          eventTitle: (lang === 'en' && event!.title_en) || event!.title, siteUrl: (settings.public as { site_url?: string }).site_url || null,
        })
        return { ok: true, id: data.id, code: data.code, token: data.public_token, status: data.status, table: table?.name ?? null, zone: zoneName, checkout_url }
      } catch (err) {
        console.error('[venue] no se pudo abrir el pago del cover', err)
        await db.from('reservations').delete().eq('id', data.id)
        return fail(502, 'No pudimos abrir el pago, intenta de nuevo en un momento', 'We could not open the payment, please try again shortly')
      }
    }
    await notify(org, !!input.staff, { ...row, code: data.code, token: data.public_token, zoneName, tableName: table?.name ?? null, eventTitle: event?.title ?? null })
    return { ok: true, id: data.id, code: data.code, token: data.public_token, status: data.status, table: table?.name ?? null, zone: zoneName }
  }
  return fail(409, 'Alguien acaba de tomar esa mesa, intenta otro horario', 'Someone just took that table, please try again')
}

/** Avisa por WhatsApp una reserva ya guardada (se usa cuando el cover se paga). */
export async function notifyReservation(db: DB, id: string) {
  const { data: r } = await db.from('reservations')
    .select('organization_id, code, public_token, status, service_date, arrival_time, party_size, customer_name, customer_phone, occasion, notes, lang, zone_id, table_id, event_id')
    .eq('id', id).maybeSingle()
  if (!r) return
  const [{ data: org }, { data: zone }, { data: table }, { data: ev }] = await Promise.all([
    db.from('organizations').select('id, name, slug, timezone, venue_settings, business_type, whatsapp_number, ultramsg_instance, ultramsg_token').eq('id', r.organization_id).single(),
    r.zone_id ? db.from('venue_zones').select('name').eq('id', r.zone_id).maybeSingle() : Promise.resolve({ data: null }),
    r.table_id ? db.from('venue_tables').select('name').eq('id', r.table_id).maybeSingle() : Promise.resolve({ data: null }),
    r.event_id ? db.from('events').select('title').eq('id', r.event_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!org) return
  await notify(org, false, { ...r, token: r.public_token, zoneName: zone?.name ?? null, tableName: table?.name ?? null, eventTitle: ev?.title ?? null })
}

async function notify(
  org: VenueOrg & { whatsapp_number?: string | null; ultramsg_instance?: string | null; ultramsg_token?: string | null },
  fromStaff: boolean,
  r: { code: string; token: string; status: string; service_date: string; arrival_time: string; party_size: number; customer_name: string; customer_phone: string; occasion: string | null; notes: string | null; lang: string; zoneName: string | null; tableName: string | null; eventTitle: string | null },
) {
  const creds = { instance: org.ultramsg_instance, token: org.ultramsg_token }
  const passUrl = process.env.VENUE_PASS_BASE_URL ? `${process.env.VENUE_PASS_BASE_URL}/${r.token}` : null
  const tasks: Promise<unknown>[] = []
  // Lo que captura el equipo no se le avisa al mismo equipo
  if (org.whatsapp_number && !fromStaff) {
    tasks.push(sendMessage(`${waId(org.whatsapp_number)}@c.us`,
      `🌙 *Nueva reserva ${r.code}*${r.status === 'waitlist' ? ' (lista de espera)' : ''}\n👤 ${r.customer_name} (+${r.customer_phone})\n📅 ${r.service_date} · ${r.arrival_time} · ${r.party_size} pax${r.zoneName ? `\n📍 ${r.zoneName}${r.tableName ? ` · ${r.tableName}` : ''}` : ''}${r.eventTitle ? `\n🎧 ${r.eventTitle}` : ''}${r.occasion ? `\n✨ ${r.occasion}` : ''}${r.notes ? `\n📝 ${r.notes}` : ''}`,
      creds))
  }
  const en = r.lang === 'en'
  const msg = r.status === 'waitlist'
    ? (en ? `Hi ${r.customer_name.split(' ')[0]}, you're on the waitlist at *${org.name}* for ${r.service_date}. We'll write to you as soon as a table opens up.`
          : `Hola ${r.customer_name.split(' ')[0]}, quedaste en lista de espera en *${org.name}* para el ${r.service_date}. Te escribimos en cuanto se libere una mesa.`)
    : (en ? `Hi ${r.customer_name.split(' ')[0]}, your night at *${org.name}* is ${r.status === 'confirmed' ? 'confirmed' : 'requested'}.\n${r.service_date} · ${r.arrival_time} · ${r.party_size} guests\nCode: *${r.code}*${passUrl ? `\nYour pass: ${passUrl}` : ''}`
          : `Hola ${r.customer_name.split(' ')[0]}, tu noche en *${org.name}* está ${r.status === 'confirmed' ? 'confirmada' : 'solicitada'}.\n${r.service_date} · ${r.arrival_time} · ${r.party_size} personas\nCódigo: *${r.code}*${passUrl ? `\nTu pase: ${passUrl}` : ''}`)
  if (r.customer_phone) tasks.push(sendMessage(r.customer_phone, msg, creds))
  await Promise.allSettled(tasks)
}

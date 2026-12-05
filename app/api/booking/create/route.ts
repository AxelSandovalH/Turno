import { NextResponse } from 'next/server'
import { stripeFor } from '@/lib/org-stripe'
import { staffCanDo } from '@/lib/staff-services'
import { hasCapability } from '@/lib/profiles/registry'
import { resolveProperty } from '@/lib/properties'
import { staffSlots } from '@/lib/booking-slots'
import { createServiceClient } from '@/lib/supabase/service'
import { createDepositCheckoutSession } from '@/lib/stripe'
import { sendMessage } from '@/lib/ultramsg'
import { addMinutes } from 'date-fns'
import { fromZonedTime, toZonedTime, format } from 'date-fns-tz'
import { es } from 'date-fns/locale'

const DEPOSIT_TIMEOUT_MINUTES = 20

// Crea la cita directamente desde la página pública de reservas (sin pasar
// por WhatsApp) — misma lógica que el tool create_appointment del bot:
// valida el slot, registra al cliente, bloquea el horario y, si el negocio
// cobra anticipo, genera el checkout de Stripe antes de confirmar.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const { slug, service_id, date, slot, customer_name, customer_phone } = body ?? {}
  let staff_id: string = body?.staff_id

  if (!slug || !service_id || !staff_id || !date || !slot || !customer_name?.trim() || !customer_phone?.trim()) {
    return NextResponse.json({ error: 'Faltan datos' }, { status: 400 })
  }

  // E.164 permite hasta 15 dígitos; menos de 8 no es un número real
  const phoneDigits = String(customer_phone).replace(/\D/g, '')
  if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    return NextResponse.json({ error: 'El número de WhatsApp no es válido' }, { status: 400 })
  }

  // Respuestas del cliente en un formulario propio (p. ej. el sitio de un negocio). Texto libre, acotado.
  const customerNotes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 1000) : ''

  const db = createServiceClient()

  const { data: org } = await db
    .from('organizations')
    .select('id, name, timezone, whatsapp_number, ultramsg_instance, ultramsg_token, deposit_enabled, deposit_amount, currency, business_type')
    .eq('slug', slug)
    .eq('is_active', true)
    .single()
  if (!org) return NextResponse.json({ error: 'Negocio no encontrado' }, { status: 404 })

  const { data: branch } = await db
    .from('branches')
    .select('id')
    .eq('organization_id', org.id)
    .eq('is_active', true)
    .maybeSingle()

  const { data: service } = await db
    .from('services')
    .select('name, duration_minutes')
    .eq('id', service_id)
    .eq('organization_id', org.id)
    .eq('is_active', true)
    .single()
  if (!service) return NextResponse.json({ error: 'Servicio no encontrado' }, { status: 404 })

  // 'any' (solo limpieza): se asigna a la primera persona que de verdad esté libre en ese horario
  if (staff_id === 'any') {
    if (!hasCapability(org.business_type, 'properties')) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 })
    const { data: team } = await db.from('staff').select('id').eq('organization_id', org.id).eq('is_active', true).order('name')
    let free = ''
    for (const person of team ?? []) {
      const open = await staffSlots(db, { organizationId: org.id, timezone: org.timezone, staffId: person.id, serviceId: service_id, duration: service.duration_minutes, date, deadline: String(body?.deadline ?? '') })
      if (open.includes(slot)) { free = person.id; break }
    }
    if (!free) return NextResponse.json({ error: 'Ese horario ya no está disponible. Elige otro.' }, { status: 409 })
    staff_id = free
  }

  const { data: staff } = await db
    .from('staff')
    .select('name')
    .eq('id', staff_id)
    .eq('organization_id', org.id)
    .eq('is_active', true)
    .single()
  if (!staff) return NextResponse.json({ error: 'Profesional no encontrado' }, { status: 404 })
  if (!(await staffCanDo(db, staff_id, service_id))) return NextResponse.json({ error: 'Ese profesional no ofrece este servicio' }, { status: 400 })

  const startsAt = fromZonedTime(`${date}T${slot}:00`, org.timezone)
  const endsAt = addMinutes(startsAt, service.duration_minutes)
  if (startsAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: 'Ese horario ya pasó, elige otro' }, { status: 400 })
  }

  const phone = phoneDigits

  // Confirma que el slot sigue libre justo antes de reservar (evita doble booking)
  const { data: conflict } = await db
    .from('appointments')
    .select('id')
    .eq('staff_id', staff_id)
    .eq('status', 'confirmed')
    .lt('starts_at', endsAt.toISOString())
    .gt('ends_at', startsAt.toISOString())
    .maybeSingle()
  if (conflict) {
    return NextResponse.json({ error: 'Ese horario ya no está disponible. Elige otro.' }, { status: 409 })
  }

  // Limpieza de propiedades: cada reserva lleva propiedad y hora límite de entrega
  const needsProperty = hasCapability(org.business_type, 'properties')
  let deadlineAt: Date | null = null
  if (needsProperty) {
    const deadline = String(body?.deadline ?? '')
    if (!/^\d{2}:\d{2}$/.test(deadline)) return NextResponse.json({ error: 'Indica la hora límite de entrega' }, { status: 400 })
    deadlineAt = fromZonedTime(`${date}T${deadline}:00`, org.timezone)
    if (endsAt > deadlineAt) return NextResponse.json({ error: 'Con ese horario el servicio no termina antes de la hora límite. Elige uno más temprano.' }, { status: 400 })
    if (!body?.property_id && !String(body?.property_name ?? '').trim()) return NextResponse.json({ error: 'Indica la propiedad' }, { status: 400 })
  }

  const { data: customer } = await db
    .from('customers')
    .upsert({ organization_id: org.id, phone, name: customer_name.trim() }, { onConflict: 'organization_id,phone' })
    .select('id')
    .single()
  if (!customer) return NextResponse.json({ error: 'Error al registrar tus datos' }, { status: 500 })

  const property = needsProperty
    ? await resolveProperty(db, { organizationId: org.id, customerId: customer.id, propertyId: body?.property_id, name: body?.property_name, zone: body?.property_zone })
    : null
  if (needsProperty && !property) return NextResponse.json({ error: 'No encontramos esa propiedad. Revisa que tu WhatsApp sea el registrado.' }, { status: 400 })

  const propertyNote = property && deadlineAt ? `Propiedad: ${property.name}${property.zone ? ` · ${property.zone}` : ''} · Entregar antes de las ${body.deadline}` : ''
  const { data: appointment, error: apptError } = await db
    .from('appointments')
    .insert({
      organization_id: org.id,
      branch_id: branch?.id ?? null,
      customer_id: customer.id,
      staff_id,
      service_id,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      status: 'confirmed',
      ...(property && deadlineAt ? { property_id: property.id, deadline_at: deadlineAt.toISOString() } : {}),
      ...(propertyNote || customerNotes ? { notes: [propertyNote, customerNotes].filter(Boolean).join('\n') } : {}),
    })
    .select('id')
    .single()
  if (apptError || !appointment) {
    return NextResponse.json({ error: apptError?.message ?? 'No se pudo crear la cita' }, { status: 500 })
  }

  await db.from('audit_logs').insert({
    organization_id: org.id,
    actor_type: 'customer',
    action: 'appointment.created',
    resource_type: 'appointment',
    resource_id: appointment.id,
    metadata: { customer_phone: phone, customer_name, source: 'booking-page' },
  })

  const localTime = format(toZonedTime(startsAt, org.timezone), "EEEE d 'de' MMMM 'a las' h:mm a", { timeZone: org.timezone, locale: es })
  const creds = { instance: org.ultramsg_instance, token: org.ultramsg_token }
  const propertyLine = property ? `\n🏠 ${property.name}${property.zone ? ` (${property.zone})` : ''} · entregar antes de las ${body.deadline}` : ''
  const notesLine = customerNotes ? `\n📝 ${customerNotes}` : ''

  // Anticipo requerido: la cita ya bloqueó el horario — se confirma al pagar
  if (org.deposit_enabled && Number(org.deposit_amount) > 0) {
    try {
      const { url, sessionId } = await createDepositCheckoutSession({
        organizationId: org.id,
        appointmentId: appointment.id,
        amountPesos: Number(org.deposit_amount),
        currency: org.currency,
        client: await stripeFor(org.id),
        businessName: org.name,
        serviceName: service.name,
      })
      const expiresAt = new Date(Date.now() + DEPOSIT_TIMEOUT_MINUTES * 60000).toISOString()
      await db.from('appointments').update({
        deposit_status: 'pending',
        deposit_amount: org.deposit_amount,
        stripe_checkout_session_id: sessionId,
        deposit_checkout_url: url,
        deposit_expires_at: expiresAt,
      }).eq('id', appointment.id)

      if (org.whatsapp_number) {
        await sendMessage(
          `${org.whatsapp_number}@c.us`,
          `📅 *Nueva cita desde la página de reservas*\n👤 ${customer_name} (${phone})\n💆 ${service.name} con ${staff.name}\n🕐 ${localTime}${propertyLine}${notesLine}\n⏳ Esperando anticipo del cliente`,
          creds
        ).catch(() => {})
      }

      return NextResponse.json({ ok: true, requiresPayment: true, checkoutUrl: url })
    } catch (err) {
      console.error('[booking/create] deposit checkout failed:', err)
      // Sin link de pago, la cita sigue existiendo — mejor confirmarla sin anticipo que perderla
    }
  }

  // Sin anticipo: la cita queda confirmada de inmediato
  if (org.whatsapp_number) {
    await sendMessage(
      `${org.whatsapp_number}@c.us`,
      `📅 *Nueva cita desde la página de reservas*\n👤 ${customer_name} (${phone})\n💆 ${service.name} con ${staff.name}\n🕐 ${localTime}${propertyLine}${notesLine}`,
      creds
    ).catch(() => {})
  }
  await sendMessage(
    phone,
    `✅ ¡Tu cita quedó confirmada!\n\n💆 ${service.name}\n📅 ${localTime}\n👤 Con ${staff.name}\n\nTe esperamos en *${org.name}*.`,
    creds
  ).catch(() => {})

  return NextResponse.json({ ok: true, requiresPayment: false, appointmentId: appointment.id, staffName: staff.name })
}

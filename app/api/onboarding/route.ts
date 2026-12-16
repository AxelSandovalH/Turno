import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { onboardingAccount } from '@/lib/onboarding-account'
import { stripe } from '@/lib/stripe'
import { planHasBot } from '@/lib/plans'
import { resend, FROM } from '@/lib/resend'
import { welcomeEmailHtml, welcomeEmailText } from '@/lib/emails/welcome'
import { hasCapability } from '@/lib/profiles/registry'
import { sanitizeDemoSeed } from '@/lib/demo/seed'
import { recordFunnel } from '@/lib/funnel/server'

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip accents: barbería → barberia
    .replace(/[^a-z0-9\s-]/g, '')    // drop anything not alphanumeric/space/dash
    .trim()
    .replace(/[\s-]+/g, '-')         // collapse spaces/dashes into single dash
    .replace(/^-|-$/g, '')
    || 'negocio'
}

async function uniqueSlug(db: ReturnType<typeof createServiceClient>, base: string): Promise<string> {
  const { data: existing } = await db
    .from('organizations')
    .select('slug')
    .like('slug', `${base}%`)

  const taken = new Set((existing ?? []).map(o => o.slug))
  if (!taken.has(base)) return base

  for (let i = 2; i < 100; i++) {
    const candidate = `${base}-${i}`
    if (!taken.has(candidate)) return candidate
  }
  return `${base}-${Date.now()}`
}

/** Fin de la prueba gratis de una suscripción (null si no tiene). */
async function trialEndIso(subId: string): Promise<string | null> {
  try {
    const sub = await stripe.subscriptions.retrieve(subId)
    return sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null
  } catch { return null }
}

export async function POST(req: Request) {
  const { userId: claimedUserId, name, slug, whatsappNumber, businessType, stripeSessionId, demoPlan, funnelSession } = await req.json()
  if (!name || !whatsappNumber) {
    return NextResponse.json({ error: 'Faltan campos requeridos' }, { status: 400 })
  }

  const db = createServiceClient()

  // La cuenta que recibe el negocio sale de la sesión, no del cuerpo de la petición
  const account = await onboardingAccount(db, claimedUserId)
  if (!account.ok) return NextResponse.json({ error: account.error }, { status: account.status })
  const { userId, email } = account

  // Generate a clean, unique slug from the business name
  const baseSlug = slugify(slug || name)
  const finalSlug = await uniqueSlug(db, baseSlug)

  // Create organization — queda en 'trialing' (default) hasta que pague; el
  // SubscriptionGate bloquea el dashboard mientras tanto
  const { data: org, error: orgError } = await db
    .from('organizations')
    .insert({ name, slug: finalSlug, whatsapp_number: whatsappNumber, business_type: businessType ?? 'barbershop' })
    .select()
    .single()

  if (orgError) {
    console.error('[onboarding] no se pudo crear el negocio:', orgError.message)
    // Giro que existe en el código pero no en la base de datos (falta una migración): mensaje claro en vez del error crudo
    if (/enum business_type/i.test(orgError.message)) {
      return NextResponse.json({ error: 'Ese tipo de negocio aún no está activado en el sistema. Elige otro por ahora o escríbenos y lo activamos.' }, { status: 500 })
    }
    return NextResponse.json({ error: orgError.message }, { status: 500 })
  }

  await recordFunnel('org_created', { session: typeof funnelSession === 'string' ? funnelSession : null, orgId: org.id, segment: businessType ?? 'barbershop' })

  // Sucursal por defecto — sin esta fila, el bot de WhatsApp no puede crear
  // citas (create_appointment necesita un branch_id válido)
  await db.from('branches').insert({ organization_id: org.id, name, is_active: true })

  // Si el negocio era un prospecto del agente de ventas, queda como ganado y se le deja de escribir
  const last10 = String(whatsappNumber).replace(/\D/g, '').slice(-10)
  if (last10.length === 10) {
    await db.from('prospects').update({ status: 'won' }).eq('phone_key', last10).neq('status', 'opted_out')
  }

  // Demo de la landing: el color de marca y los servicios que la IA armó quedan como BORRADOR. Los servicios
  // se siembran inactivos: sus precios son de ejemplo y el asistente de configuración los confirma con el dueño
  // antes de publicarlos en su página de reservas.
  const seed = sanitizeDemoSeed(demoPlan)
  if (seed) {
    try {
      if (seed.accent) await db.from('organizations').update({ primary_color: seed.accent }).eq('id', org.id)
      if (seed.services.length && hasCapability(businessType ?? 'barbershop', 'appointments')) {
        await db.from('services').insert(seed.services.map(s => ({
          organization_id: org.id, name: s.name, description: s.description || null,
          duration_minutes: s.duration, price: s.price, is_active: false,
        })))
      }
    } catch (err) { console.error('[onboarding] no se pudo sembrar la demo:', err) }
  }

  // Create staff record as owner
  const { error: staffError } = await db.from('staff').insert({
    organization_id: org.id,
    name: name,
    role: 'Dueño',
    is_owner: true,
    email,
    is_active: true,
  })
  // El negocio ya existe: no se aborta el alta, pero sin esta fila no hay dueño a quien avisar
  if (staffError) console.error('[onboarding] no se pudo crear el dueño:', org.id, staffError.message)

  // Liga la cuenta al negocio. app_metadata solo lo escribe el servidor: es la fuente de verdad de los permisos
  const { error: metaError } = await db.auth.admin.updateUserById(userId, {
    app_metadata: { organization_id: org.id },
  })

  if (metaError) return NextResponse.json({ error: metaError.message }, { status: 500 })

  // Compra directa desde el anuncio (/comprar): el pago ocurrió ANTES de crear
  // la cuenta. Reclamamos la sesión de Stripe y activamos la org de inmediato.
  let alreadyPaid = false
  if (stripeSessionId) {
    try {
      const session = await stripe.checkout.sessions.retrieve(stripeSessionId)
      const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
      const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
      // Solo sesiones de compra directa, pagadas y sin org reclamada aún
      const paidOrTrial = session.payment_status === 'paid' || session.payment_status === 'no_payment_required'
      if (paidOrTrial && ['direct-ad', 'offer-25'].includes(session.metadata?.source ?? '') && subId) {
        const { data: claimed } = await db
          .from('organizations')
          .select('id')
          .eq('stripe_subscription_id', subId)
          .maybeSingle()
        if (!claimed) {
          const planKey = session.metadata?.plan
          await db.from('organizations').update({
            subscription_status: 'active',
            // El plan 'agenda' no incluye el bot de WhatsApp
            whatsapp_bot_enabled: planHasBot(planKey),
            stripe_subscription_id: subId,
            trial_ends_at: await trialEndIso(subId),
            ...(customerId ? { stripe_customer_id: customerId } : {}),
          }).eq('id', org.id)
          // Liga la suscripción a la org para que los webhooks futuros la encuentren
          await stripe.subscriptions.update(subId, {
            metadata: { organization_id: org.id, plan: planKey ?? 'asistente' },
          }).catch(err => console.error('[onboarding] sub metadata update failed:', err))
          alreadyPaid = true
        }
      }
    } catch (err) {
      console.error('[onboarding] claim stripe session failed:', err)
    }
  }

  // Correo de bienvenida: solo en la compra directa (/comprar), donde el pago
  // ya ocurrió. En el registro normal lo manda el webhook al confirmarse el
  // cobro — si se enviara aquí llegaría mientras el usuario sigue en Stripe.
  if (email && alreadyPaid) {
    resend.emails.send({
      from: FROM,
      to: email,
      subject: `¡Bienvenido a QuickTurno, ${name}!`,
      html: welcomeEmailHtml({ businessName: name, whatsappNumber }),
      text: welcomeEmailText({ businessName: name, whatsappNumber }),
    }).catch(err => console.error('[onboarding] welcome email failed:', err))
  }

  return NextResponse.json({ organizationId: org.id, alreadyPaid })
}

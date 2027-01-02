import { createServiceClient } from '@/lib/supabase/service'
import { handleDepositPaid } from '@/lib/deposits'
import { markOrderPaid } from '@/lib/orders'
import { sendMessage, type UltramsgCreds } from '@/lib/ultramsg'
import { getOrgStripe } from '@/lib/org-stripe'
import { fmtMoney, normCurrency } from '@/lib/currency'
import { phoneKey } from '@/lib/sales/phone'
import { contractAfterDeposit } from '@/lib/rancho-contract-flow'
import { getOpenConsultByCode, hasRecentOnDemandConsult, onDemandNumber, type ConsultLine } from '@/lib/owner-consults'

const MAX_AMOUNT = 5000          // tope por link (en la moneda del negocio)
const MAX_AMOUNT_EVENT = 150000  // tope de un anticipo de evento (Rancho McCoy)
const MAX_PENDING_PER_CUSTOMER = 3
const EXPIRE_HOURS = 24

/** Número de WhatsApp mexicano en el formato que pide UltraMsg (521 + 10 dígitos); otros países se dejan tal cual. */
export function waId(raw: string): string {
  const d = String(raw ?? '').replace(/\D/g, '')
  if (d.length === 10) return `521${d}`
  if (d.length === 12 && d.startsWith('52')) return `521${d.slice(2)}`
  return d
}

export const isOwnerPhone = (ownerNumber: string | null | undefined, phone: string) =>
  !!ownerNumber && phoneKey(ownerNumber) === phoneKey(phone)

interface OrgCtx { id: string; name: string; whatsapp_number: string | null; currency: string | null; creds: UltramsgCreds }

/** Moneda de una solicitud: la suya si la trae (anticipos de evento en MXN/USD) o la del negocio. Si difiere de la del negocio se rotula con el código. */
const reqCurrency = (org: { currency?: unknown }, req: { currency?: string | null }) => normCurrency(req.currency ?? org.currency)
const reqMoney = (org: { currency?: unknown }, req: { currency?: string | null }, n: number) => {
  const c = reqCurrency(org, req)
  return req.currency && c !== normCurrency(org.currency) ? `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${c.toUpperCase()}` : fmtMoney(n, c)
}

/** Crea el link de Stripe de una solicitud ya aprobada y se lo manda al cliente (cita: el horario sigue apartado 30 minutos). */
async function issuePaymentLink(org: OrgCtx, req: { id: string; amount: number | string; description: string; customer_phone: string; currency?: string | null; order_id?: string | null; appointment_id?: string | null }): Promise<{ ok: boolean }> {
  const db = createServiceClient()
  try {
    const acct = await getOrgStripe(org.id)
    if (!acct) throw new Error('sin Stripe propio')
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.quickturno.app'
    const session = await acct.client.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: reqCurrency(org, req), unit_amount: Math.round(Number(req.amount) * 100), product_data: { name: String(req.description).slice(0, 120) } } }],
      success_url: `${baseUrl}/deposit/success`,
      cancel_url: `${baseUrl}/deposit/cancelled`,
      metadata: { type: 'custom_payment', request_id: req.id, organization_id: org.id, ...(req.order_id ? { order_id: req.order_id } : {}), ...(req.appointment_id ? { appointment_id: req.appointment_id } : {}) },
      payment_intent_data: { description: `${req.description} — ${org.name}`, metadata: { request_id: req.id } },
    })
    await db.from('payment_link_requests').update({ checkout_url: session.url, checkout_session_id: session.id }).eq('id', req.id)
    if (req.appointment_id) await db.from('appointments').update({ stripe_checkout_session_id: session.id, deposit_checkout_url: session.url, deposit_expires_at: new Date(Date.now() + 30 * 60_000).toISOString() }).eq('id', req.appointment_id)
    await sendMessage(req.customer_phone, `Listo. Aquí tienes tu link de pago por *${String(req.description).split('\n')[0]}* (${reqMoney(org, req, Number(req.amount))}):\n${session.url}\n\nEs seguro y se paga con tarjeta.${req.appointment_id ? ' Tu cita queda confirmada en cuanto se reciba el pago; tienes 30 minutos para pagar.' : ' Al pagar te avisamos por aquí.'}`, org.creds)
    return { ok: true }
  } catch (err) {
    console.error('[payment-links] no se pudo crear el link', err)
    return { ok: false }
  }
}

/** El bot pide un link: se guarda como pendiente y se le consulta al dueño. El cliente NO recibe nada todavía. */
export async function requestPaymentLink(org: OrgCtx, input: { customerPhone: string; customerName?: string; amount: number; description: string; orderId?: string; appointmentId?: string; auto?: boolean; currency?: 'mxn' | 'usd'; maxAmount?: number; eventData?: Record<string, unknown> }): Promise<{ ok: true; code: string; sent?: boolean } | { ok: false; error: string }> {
  if (!org.whatsapp_number) return { ok: false, error: 'El negocio no tiene número del responsable configurado' }
  const amount = Math.round(Number(input.amount) * 100) / 100
  const description = String(input.description ?? '').trim().slice(0, input.orderId || input.appointmentId ? 400 : 120)
  if (!(amount > 0) || amount > (input.maxAmount ?? MAX_AMOUNT)) return { ok: false, error: `El monto debe estar entre 1 y ${input.maxAmount ?? MAX_AMOUNT}` }
  if (description.length < 3) return { ok: false, error: 'Falta la descripción del cobro' }

  const db = createServiceClient()
  const stripe = await getOrgStripe(org.id)
  if (!stripe) return { ok: false, error: 'Este negocio no tiene Stripe propio configurado' }

  const since = new Date(Date.now() - EXPIRE_HOURS * 3600_000).toISOString()
  const { data: pending } = await db.from('payment_link_requests').select('id, code').eq('organization_id', org.id).eq('status', 'pending').gte('created_at', since)
  if ((pending ?? []).filter(p => p).length >= 20) return { ok: false, error: 'Hay demasiadas solicitudes pendientes de aprobar' }
  const { count } = await db.from('payment_link_requests').select('id', { count: 'exact', head: true })
    .eq('organization_id', org.id).eq('customer_phone', input.customerPhone).eq('status', 'pending').gte('created_at', since)
  if ((count ?? 0) >= MAX_PENDING_PER_CUSTOMER) return { ok: false, error: 'Ya hay solicitudes de este cliente esperando aprobación' }

  // Código corto que no choque con otro pendiente del mismo negocio
  const used = new Set((pending ?? []).map(p => p.code))
  let code = ''
  for (let i = 0; i < 20 && (!code || used.has(code)); i++) code = String(Math.floor(1000 + Math.random() * 9000))
  if (used.has(code)) return { ok: false, error: 'No se pudo generar la solicitud, intenta de nuevo' }

  const { error } = await db.from('payment_link_requests').insert({
    organization_id: org.id, code, order_id: input.orderId ?? null, appointment_id: input.appointmentId ?? null, customer_phone: input.customerPhone, customer_name: input.customerName?.slice(0, 80) || null, amount, description,
    ...(input.currency ? { currency: input.currency } : {}),
    ...(input.eventData ? { event_data: input.eventData } : {}),
  })
  if (error) { console.error('[payment-links] insert', error.message); return { ok: false, error: 'No se pudo registrar la solicitud' } }

  // Cobro automático (importe calculado por el sistema, no por el modelo): se envía el link de inmediato y al responsable solo se le avisa.
  // Si Stripe falla, la solicitud vuelve al flujo normal de aprobación.
  if (input.auto) {
    const { data: row } = await db.from('payment_link_requests').update({ status: 'approved', decided_at: new Date().toISOString() })
      .eq('organization_id', org.id).eq('code', code).eq('status', 'pending').select('*').single()
    if (row) {
      const sent = await issuePaymentLink(org, row)
      if (sent.ok) {
        await sendMessage(`${waId(org.whatsapp_number)}@c.us`, `✅ *Link de pago enviado automáticamente* (solicitud ${code})\nCliente: ${input.customerName || 'sin nombre'} (${input.customerPhone})\nConcepto: ${description}\nMonto: ${reqMoney(org, input, amount)}\n\nTe aviso cuando lo pague.`, org.creds).catch(() => {})
        return { ok: true, code, sent: true }
      }
      await db.from('payment_link_requests').update({ status: 'pending', decided_at: null }).eq('id', row.id)
    }
  }

  await sendMessage(
    `${waId(org.whatsapp_number)}@c.us`,
    `💳 *Solicitud de link de pago*\nCliente: ${input.customerName || 'sin nombre'} (${input.customerPhone})\nConcepto: ${description}\nMonto: ${reqMoney(org, input, amount)}\n\nResponde *SI ${code}* para enviarle el link o *NO ${code}* para rechazarla.`,
    org.creds
  ).catch(e => console.error('[payment-links] aviso al dueño falló', e))
  return { ok: true, code }
}

/** Respuesta del dueño ("SI 1234" / "NO 1234"; sin código si hay una sola pendiente). Devuelve true si se atendió. */
export async function handleOwnerDecision(org: OrgCtx & { slug: string }, text: string): Promise<boolean> {
  const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
  const m = t.match(/^(si|ok|aprobar|aprobado|autorizo|no|rechazar|rechazo)\b[\s:#-]*(\d{4})?$/)
  if (!m) return false
  const approve = ['si', 'ok', 'aprobar', 'aprobado', 'autorizo'].includes(m[1])
  const db = createServiceClient()
  const since = new Date(Date.now() - EXPIRE_HOURS * 3600_000).toISOString()

  const { data: pend } = await db.from('payment_link_requests').select('*').eq('organization_id', org.id).eq('status', 'pending').gte('created_at', since).order('created_at')
  const list = pend ?? []
  if (list.length === 0) return false // nada pendiente: es un mensaje normal ("SI" a un recordatorio de cita, etc.)

  const req = m[2] ? list.find(r => r.code === m[2]) : list.length === 1 ? list[0] : undefined
  if (!req) {
    const lines = list.map(r => `• ${r.code}: ${r.customer_name || r.customer_phone} — ${r.description} (${reqMoney(org, r, Number(r.amount))})`).join('\n')
    await sendMessage(`${waId(org.whatsapp_number ?? '')}@c.us`, `Tienes ${list.length} solicitudes pendientes. Responde con el código:\n${lines}`, org.creds).catch(() => {})
    return true
  }

  // Reclama la solicitud de forma atómica: dos "SI" seguidos no generan dos links
  const { data: claimed } = await db.from('payment_link_requests')
    .update({ status: approve ? 'approved' : 'rejected', decided_at: new Date().toISOString() })
    .eq('id', req.id).eq('status', 'pending').select('id')
  if (!claimed?.length) return true

  const ownerTo = `${waId(org.whatsapp_number ?? '')}@c.us`
  if (!approve) {
    if (req.order_id) await db.from('orders').update({ status: 'cancelled' }).eq('id', req.order_id).eq('organization_id', org.id)
    if (req.appointment_id) await db.from('appointments').update({ status: 'cancelled', deposit_status: null }).eq('id', req.appointment_id).eq('organization_id', org.id)
    await sendMessage(ownerTo, `Listo, rechazada la solicitud ${req.code}. No se envió nada al cliente.`, org.creds).catch(() => {})
    await sendMessage(req.customer_phone, req.appointment_id ? 'Por ahora no podemos confirmar esa cita en ese horario. Escríbenos y con gusto buscamos otra opción.' : 'Por ahora no podemos generar ese cobro. Si necesitas ayuda, escríbenos y con gusto te apoyamos.', org.creds).catch(() => {})
    return true
  }

  // Cita que ya se liberó mientras esperaba la aprobación: no se manda un link para una cita cancelada
  if (req.appointment_id) {
    const { data: appt } = await db.from('appointments').select('status').eq('id', req.appointment_id).maybeSingle()
    if (appt?.status === 'cancelled') {
      await db.from('payment_link_requests').update({ status: 'expired' }).eq('id', req.id)
      await sendMessage(ownerTo, `Esa cita (solicitud ${req.code}) ya se liberó porque pasó el tiempo de espera. No envié el link; si el cliente aún la quiere, que agende otra vez.`, org.creds).catch(() => {})
      return true
    }
  }

  const sent = await issuePaymentLink(org, req)
  if (sent.ok) {
    await sendMessage(ownerTo, `✅ Link enviado a ${req.customer_name || req.customer_phone} (solicitud ${req.code}). Te aviso cuando lo pague.`, org.creds).catch(() => {})
  } else {
    await db.from('payment_link_requests').update({ status: 'pending', decided_at: null }).eq('id', req.id)
    await sendMessage(ownerTo, `⚠️ No pude crear el link de ${req.code}. Intenta responder SI ${req.code} otra vez; si sigue fallando revisa la conexión de Stripe.`, org.creds).catch(() => {})
  }
  return true
}

/** Stripe confirmó el pago de un link aprobado: avisa al cliente y al dueño. Idempotente. */
export async function markPaymentLinkPaid(requestId: string, orgId: string, paymentIntent: string | null = null) {
  const db = createServiceClient()
  const { data: updated } = await db.from('payment_link_requests')
    .update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('id', requestId).eq('organization_id', orgId).eq('status', 'approved').select('*')
  const req = updated?.[0]
  if (!req) return
  // Link de un pedido: se marca pagado y ahí mismo se avisa al negocio y al cliente (mismo aviso que un pedido normal)
  if (req.order_id) { await markOrderPaid(req.order_id, paymentIntent); return }
  // Link de una cita: se confirma y se avisa al cliente y al negocio
  if (req.appointment_id) { await handleDepositPaid(db, req.appointment_id, { fullPayment: true }); return }
  const { data: org } = await db.from('organizations').select('name, whatsapp_number, ultramsg_instance, ultramsg_token, currency').eq('id', orgId).single()
  if (!org) return
  const creds = { instance: org.ultramsg_instance, token: org.ultramsg_token }
  // Anticipo de un evento (Rancho McCoy): con los datos de la cotización se genera el contrato y se le manda al responsable
  if (req.event_data) {
    await contractAfterDeposit({ id: orgId, name: org.name, whatsapp_number: org.whatsapp_number, creds }, req).catch(err => console.error('[contrato] no se pudo generar', err))
  }
  if (req.customer_phone !== 'manual') await sendMessage(req.customer_phone, `✅ Recibimos tu pago de ${reqMoney(org, req, Number(req.amount))} por *${req.description}*. ¡Gracias!`, creds).catch(() => {})
  const paid = `💰 *Pago recibido*\n${req.customer_name || req.customer_phone}: ${req.description} — ${reqMoney(org, req, Number(req.amount))}`
  if (org.whatsapp_number) await sendMessage(`${waId(org.whatsapp_number)}@c.us`, paid, creds).catch(() => {})
  // Pedido de Cabo On Demand: también se le avisa a su responsable, que es quien lo surte
  const lineNumber = onDemandNumber()
  if (lineNumber && req.customer_phone !== 'manual' && !isOwnerPhone(org.whatsapp_number, lineNumber) && await hasRecentOnDemandConsult(orgId, String(req.customer_phone).replace(/\D/g, '')).catch(() => false)) {
    await sendMessage(`${waId(lineNumber)}@c.us`, paid, creds).catch(() => {})
  }
}


const MAX_MANUAL = 150000

/**
 * El responsable pide un link de cobro por WhatsApp ("link 120 usd IV Recovery Juan"): se crea ya aprobado (lo pide él) y se le devuelve
 * a ÉL para que lo reenvíe al cliente. Al pagarse se le avisa solo a él (customer_phone 'manual' = sin aviso al cliente).
 */
export async function createManualPaymentLink(org: OrgCtx, input: { amount: number; description: string; currency?: 'mxn' | 'usd'; customerPhone?: string; customerName?: string | null }): Promise<{ ok: true; url: string; code: string } | { ok: false; error: string }> {
  const amount = Math.round(Number(input.amount) * 100) / 100
  const description = String(input.description ?? '').trim().slice(0, 200)
  if (!(amount > 0) || amount > MAX_MANUAL) return { ok: false, error: `El monto debe estar entre 1 y ${MAX_MANUAL}` }
  if (description.length < 3) return { ok: false, error: 'Falta el concepto del cobro' }
  const acct = await getOrgStripe(org.id)
  if (!acct) return { ok: false, error: 'Este negocio no tiene Stripe propio configurado' }

  const db = createServiceClient()
  const code = String(Math.floor(1000 + Math.random() * 9000))
  const { data: row, error } = await db.from('payment_link_requests').insert({
    organization_id: org.id, code, customer_phone: input.customerPhone ?? 'manual', customer_name: input.customerName ?? null, amount, description,
    status: 'approved', decided_at: new Date().toISOString(), ...(input.currency ? { currency: input.currency } : {}),
  }).select('id').single()
  if (error || !row) { console.error('[payment-links] manual insert', error?.message); return { ok: false, error: 'No se pudo registrar el cobro' } }

  try {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.quickturno.app'
    const cur = normCurrency(input.currency ?? org.currency)
    const session = await acct.client.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: cur, unit_amount: Math.round(amount * 100), product_data: { name: description.slice(0, 120) } } }],
      success_url: `${baseUrl}/deposit/success`,
      cancel_url: `${baseUrl}/deposit/cancelled`,
      metadata: { type: 'custom_payment', request_id: row.id, organization_id: org.id },
      payment_intent_data: { description: `${description} — ${org.name}`, metadata: { request_id: row.id } },
    })
    await db.from('payment_link_requests').update({ checkout_url: session.url, checkout_session_id: session.id }).eq('id', row.id)
    return { ok: true, url: session.url ?? '', code }
  } catch (err) {
    console.error('[payment-links] manual checkout', err)
    await db.from('payment_link_requests').update({ status: 'expired' }).eq('id', row.id)
    return { ok: false, error: 'Stripe no pudo crear el link; revisa la conexión de Stripe' }
  }
}

/**
 * Mensaje del responsable pidiendo un link ("link 120 usd concepto"). Devuelve true si lo atendió. `org.whatsapp_number` es el
 * número de quien escribe. El responsable de Cabo On Demand (line "ondemand") solo puede cobrar pedidos suyos, con su código.
 */
export async function handleOwnerLinkCommand(org: OrgCtx, text: string, line: ConsultLine = 'owner'): Promise<boolean> {
  const m = text.trim().match(/^(?:link|enlace|cobro|cobrar)\s+(?:(\d{4})\s+(?=\$?\s*\d))?\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(usd|us|dolares|dólares|dls|mxn|pesos|mx)?\b\s*([\s\S]*)$/i)
  if (!m) return false
  const to = `${waId(org.whatsapp_number ?? '')}@c.us`
  const say = (b: string) => sendMessage(to, b, org.creds).catch(() => {})
  const consultCode = m[1]
  const amount = Number(m[2].replace(/,/g, ''))
  const cu = (m[3] ?? '').toLowerCase()
  const currency: 'mxn' | 'usd' | undefined = ['usd', 'us', 'dolares', 'dólares', 'dls'].includes(cu) ? 'usd' : ['mxn', 'pesos', 'mx'].includes(cu) ? 'mxn' : undefined
  const description = m[4].trim()
  if (line === 'ondemand' && !consultCode) { await say('Falta el código del pedido. Escríbelo así: "link 1234 160 usd Pedido Cabo On Demand" (el código viene en el aviso del pedido).'); return true }
  if (description.length < 3) { await say('Falta el concepto. Escríbelo así: "link 120 usd IV Recovery Juan Pérez".'); return true }
  // "link 4821 120 usd concepto": el link se le manda directo al cliente de esa conversación abierta (modo concierge)
  const target = consultCode ? await getOpenConsultByCode(org.id, consultCode, line) : null
  if (consultCode && !target) { await say(line === 'ondemand' ? `No encontré un pedido de Cabo On Demand de las últimas 24 horas con el código ${consultCode}.` : `No encontré una conversación abierta con el código ${consultCode}.`); return true }
  const r = await createManualPaymentLink(org, { amount, description, currency, customerPhone: target?.customer_phone, customerName: target?.customer_name })
  if (!r.ok) { await say(`⚠️ ${r.error}`); return true }
  if (target) {
    await sendMessage(`${target.customer_phone}@c.us`, `Aquí tienes tu link de pago por *${description.split('\n')[0]}* (${reqMoney(org, { currency }, amount)}):\n${r.url}\n\nEs seguro y se paga con tarjeta. Al pagar te avisamos por aquí.`, org.creds).catch(() => {})
    await say(`✅ Link enviado a ${target.customer_name || '+' + target.customer_phone}: ${reqMoney(org, { currency }, amount)} — ${description}. Te aviso cuando lo pague.`)
    return true
  }
  await say(`✅ Link de pago listo: ${reqMoney(org, { currency }, amount)} — ${description}\n\n${r.url}\n\nReenvíaselo al cliente. Te aviso cuando lo pague.`)
  return true
}

/** ¿Este negocio manda solos los links de pago de citas y pedidos? Tolera que la migración 052 aún no esté corrida. */
export async function autoSendEnabled(orgId: string): Promise<boolean> {
  const { data, error } = await createServiceClient().from('organizations').select('payment_auto_send').eq('id', orgId).maybeSingle()
  return !error && !!(data as { payment_auto_send?: boolean } | null)?.payment_auto_send
}

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireOrganization } from '@/lib/auth'
import { LinkForm, CopyButton, type CreateResult } from './link-form'
import { createServiceClient } from '@/lib/supabase/service'
import { getOrgStripe } from '@/lib/org-stripe'
import { networkFor, siteForSource } from '@/lib/network'
import { PANEL_LINK_NOTE, linkNote, responsibleOf } from '@/lib/network-links'

async function context() {
  const { organization } = await requireOrganization()
  const network = networkFor(organization.slug)
  if (!network) redirect('/appointments')
  return { organization, network }
}

async function createLink(form: FormData): Promise<CreateResult> {
  'use server'
  const { organization, network } = await context()
  const text = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max)
  const site = network.sites.find(s => s.key === text('site', 60))
  const service = text('service', 120), client = text('client', 120), date = text('date', 10), time = text('time', 5)
  const currency = text('currency', 3) === 'mxn' ? 'mxn' : 'usd'
  const amount = Math.round(Number(form.get('amount')) * 100) / 100
  const db = createServiceClient()
  const { data: person } = await db.from('staff').select('name').eq('id', text('staff', 60)).eq('organization_id', organization.id).maybeSingle()
  if (!site || !service || !person || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (time && !/^\d{2}:\d{2}$/.test(time)) || !(amount >= 1 && amount <= 100000)) return { error: 'Revisa los datos del link.' }

  // Si hace menos de un minuto se creó uno idéntico y sin pagar, se devuelve ese en lugar de crear otro
  const same = db.from('web_bookings').select('stripe_url').eq('organization_id', organization.id).eq('source', site.domain).eq('service_name', service)
    .eq('booking_date', date).eq('total_amount', amount).eq('currency', currency).eq('paid_amount', 0).neq('status', 'cancelled')
    .like('notes', `${PANEL_LINK_NOTE}%`).gte('created_at', new Date(Date.now() - 60_000).toISOString())
  const { data: recent } = await (client ? same.eq('customer_name', client) : same.is('customer_name', null)).limit(1)
  if (recent?.[0]?.stripe_url) return { url: recent[0].stripe_url }

  let url = ''
  try {
    const acct = await getOrgStripe(organization.id)
    if (!acct) throw new Error('sin Stripe propio')
    const price = await acct.client.prices.create({ currency, unit_amount: Math.round(amount * 100), product_data: { name: `${service} — ${site.name}` } })
    // Un solo pago por link; los datos viajan a la sesión de cobro para poder reconocerlo al pagarse
    const link = await acct.client.paymentLinks.create({
      line_items: [{ price: price.id, quantity: 1 }],
      restrictions: { completed_sessions: { limit: 1 } },
      phone_number_collection: { enabled: true },
      metadata: { panel_link: '1', source: site.domain, service_name: service, booking_date: date, ...(time ? { booking_time: time } : {}) },
    })
    const { error } = await db.from('web_bookings').insert({
      organization_id: organization.id, source: site.domain, payment_ref: link.id, service_name: service, customer_name: client || null,
      booking_date: date, booking_time: time || null, notes: linkNote(person.name), currency, paid_amount: 0, total_amount: amount, stripe_url: link.url,
    })
    if (error) {
      await acct.client.paymentLinks.update(link.id, { active: false })
      throw new Error(error.message)
    }
    url = link.url
  } catch (err) {
    console.error('[red] no se pudo crear el link', err)
  }
  revalidatePath('/red/links')
  return url ? { url } : { error: 'Stripe no aceptó la operación. Revisa que la llave del negocio permita crear links de pago.' }
}

async function cancelLink(form: FormData) {
  'use server'
  const { organization } = await context()
  const db = createServiceClient()
  const { data: row } = await db.from('web_bookings').select('id, payment_ref, paid_amount').eq('id', String(form.get('id'))).eq('organization_id', organization.id).like('notes', `${PANEL_LINK_NOTE}%`).maybeSingle()
  if (!row || Number(row.paid_amount) > 0) return
  try {
    const acct = await getOrgStripe(organization.id)
    await acct?.client.paymentLinks.update(row.payment_ref, { active: false })
  } catch (err) {
    console.error('[red] no se pudo desactivar el link', err)
    redirect('/red/links?error=stripe')
  }
  await db.from('web_bookings').update({ status: 'cancelled' }).eq('id', row.id)
  revalidatePath('/red/links')
}

/** Links de pago creados por el equipo, cada uno con su responsable y su fecha en el calendario. */
export default async function NetworkLinksPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { organization, network } = await context()
  const { error } = await searchParams
  const db = createServiceClient()
  const [{ data: staff }, { data: rows }] = await Promise.all([
    db.from('staff').select('id, name').eq('organization_id', organization.id).eq('is_active', true).order('name'),
    db.from('web_bookings').select('id, source, service_name, customer_name, booking_date, booking_time, notes, currency, paid_amount, total_amount, stripe_url, status')
      .eq('organization_id', organization.id).like('notes', `${PANEL_LINK_NOTE}%`).order('created_at', { ascending: false }).limit(100),
  ])
  const field = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'

  return (
    <div className="max-w-4xl space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">Links de pago</h1>
      {error && <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm">No se pudo cancelar el link en Stripe.</p>}

      <LinkForm action={createLink}>
        <label className="text-xs">Sitio<select name="site" required className={field}>{network.sites.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}</select></label>
        <label className="text-xs">Responsable<select name="staff" required className={field}><option value="">Elige…</option>{(staff ?? []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="text-xs">Servicio<input name="service" required className={field} /></label>
        <label className="text-xs">Cliente (opcional)<input name="client" className={field} /></label>
        <label className="text-xs">Monto<input name="amount" type="number" min="1" step="0.01" required className={field} /></label>
        <label className="text-xs">Moneda<select name="currency" className={field}><option value="usd">USD</option><option value="mxn">MXN</option></select></label>
        <label className="text-xs">Fecha del servicio<input name="date" type="date" required className={field} /></label>
        <label className="text-xs">Hora (opcional)<input name="time" type="time" className={field} /></label>
      </LinkForm>

      <div className="space-y-2">
        {(rows ?? []).map(r => {
          const paid = Number(r.paid_amount) > 0
          const cancelled = r.status === 'cancelled'
          return (
            <div key={r.id} className={`rounded-xl border border-border p-3 text-sm ${cancelled ? 'opacity-50' : ''}`}>
              <div className="flex flex-wrap justify-between gap-2">
                <b>{r.service_name}{r.customer_name ? ` · ${r.customer_name}` : ''}</b>
                <span>{cancelled ? 'Cancelado' : paid ? '✅ Pagado' : '⏳ Sin pagar'} · ${Number(r.total_amount ?? r.paid_amount).toLocaleString('en-US')} {r.currency.toUpperCase()}</span>
              </div>
              <p className="text-xs text-muted-foreground">{siteForSource(network, r.source)?.name ?? r.source} · {r.booking_date} {r.booking_time ?? ''} · Responsable: {responsibleOf(r.notes)}</p>
              {!paid && !cancelled && (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <input readOnly value={r.stripe_url ?? ''} aria-label="Link de pago" className="min-w-0 flex-1 rounded border border-border bg-muted/40 px-2 py-1 text-xs" />
                  <CopyButton url={r.stripe_url ?? ''} />
                  <form action={cancelLink}><input type="hidden" name="id" value={r.id} /><button className="text-xs text-red-500 underline">Cancelar link</button></form>
                </div>
              )}
            </div>
          )
        })}
        {!rows?.length && <p className="text-sm text-muted-foreground">Todavía no hay links creados.</p>}
      </div>
    </div>
  )
}

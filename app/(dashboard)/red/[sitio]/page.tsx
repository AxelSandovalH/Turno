import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { networkFor, siteForSource, siteLogo } from '@/lib/network'
import { responsibleOf } from '@/lib/network-links'
import { ReservasWebClient } from '../../reservas-web/reservas-web-client'

/** Módulo de un sitio de la red: sus cobros y reservas. */
export default async function NetworkSitePage({ params }: { params: Promise<{ sitio: string }> }) {
  const { organization } = await requireOrganization()
  const network = networkFor(organization.slug)
  if (!network) redirect('/appointments')
  const { sitio } = await params
  const site = network.sites.find(s => s.key === sitio)
  if (!site) notFound()

  const { data, error } = await createServiceClient().from('web_bookings')
    .select('id, source, service_name, customer_name, customer_phone, customer_email, booking_date, booking_time, location, notes, currency, paid_amount, total_amount, stripe_url, status, created_at')
    .eq('organization_id', organization.id).order('created_at', { ascending: false }).limit(1000)
  const all = (data ?? []).filter(r => siteForSource(network, r.source)?.key === site.key)
  // Los links del panel sin pagar no son cobros: se ven y se cancelan en Links de pago
  const unpaidLink = (r: (typeof all)[number]) => !!responsibleOf(r.notes) && Number(r.paid_amount) === 0
  const rows = all.filter(r => !unpaidLink(r))
  const waiting = all.filter(r => unpaidLink(r) && r.status !== 'cancelled').length

  const live = rows.filter(r => r.status !== 'cancelled')
  const total = (currency: string) => live.filter(r => r.currency === currency).reduce((s, r) => s + Number(r.paid_amount), 0)
  const money = (['usd', 'mxn'] as const).filter(c => total(c) > 0).map(c => `$${total(c).toLocaleString('en-US')} ${c.toUpperCase()}`).join(' · ') || '$0'
  const stats = [
    { label: 'Cobros', value: String(live.length) },
    { label: 'Cobrado', value: money },
    { label: 'Por agendar', value: String(rows.filter(r => r.status === 'pending').length) },
  ]

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={siteLogo(site.key)} alt={`Logo de ${site.name}`} className="h-14 w-14 rounded-xl border border-border bg-white object-contain" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">{site.name}</h1>
          <a href={`https://${site.domain}`} target="_blank" rel="noopener noreferrer" className="text-sm text-muted-foreground underline underline-offset-4">{site.domain}</a>
        </div>
        <Link href={`/red?sitio=${site.key}`} className="rounded-lg border border-border px-3 py-1.5 text-sm">Ver en calendario</Link>
      </div>

      {error && <p className="text-sm text-destructive">No se pudieron cargar los cobros.</p>}

      <div className="grid grid-cols-3 gap-3">
        {stats.map(s => (
          <div key={s.label} className="rounded-xl border border-border p-4">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="text-xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      {waiting > 0 && (
        <Link href="/red/links" className="block rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">⏳ {waiting} {waiting === 1 ? 'link sin pagar' : 'links sin pagar'} →</Link>
      )}

      {rows.length === 0
        ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Todavía no ha llegado ningún cobro de {site.domain}. Aparecerán aquí cuando el sitio los avise a Turno.</p>
        : <ReservasWebClient rows={rows} />}
    </div>
  )
}

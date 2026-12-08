import Link from 'next/link'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { syncNetworkFromStripe, diagnoseUnknown, type StripeShape } from '@/lib/network-stripe'
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { es } from 'date-fns/locale'
import { fromZonedTime, toZonedTime } from 'date-fns-tz'
import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { responsibleOf } from '@/lib/network-links'
import { networkFor, siteForSource, siteLogo } from '@/lib/network'

interface Item { day: string; time: string; title: string; who: string; siteKey: string | null; color: string }

async function sync() {
  'use server'
  const { organization } = await requireOrganization()
  const network = networkFor(organization.slug)
  if (!network) return
  let result: string
  try {
    const r = await syncNetworkFromStripe(network, organization.id)
    result = `${r.added}-${r.unknown}`
  } catch (err) {
    console.error('[red] sincronización con Stripe falló', err)
    result = 'error'
  }
  revalidatePath('/red')
  redirect(`/red?sync=${result}`)
}

/** Calendario operativo de toda la red: lo pagado en cada sitio y las citas agendadas en Turno. */
export default async function NetworkCalendarPage({ searchParams }: { searchParams: Promise<{ m?: string; sitio?: string; sync?: string; diag?: string }> }) {
  const { organization } = await requireOrganization()
  const network = networkFor(organization.slug)
  if (!network) redirect('/appointments')

  const tz = organization.timezone || 'America/Mazatlan'
  const { m, sitio, sync: synced, diag } = await searchParams
  let shapes: StripeShape[] | null = null
  if (diag) shapes = await diagnoseUnknown(network, organization.id).catch(err => { console.error('[red] diagnóstico falló', err); return null })
  const today = format(toZonedTime(new Date(), tz), 'yyyy-MM-dd')
  const month = parseISO(`${m && /^\d{4}-\d{2}$/.test(m) ? m : today.slice(0, 7)}-01T12:00:00`)
  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) })
  const from = format(days[0], 'yyyy-MM-dd'), to = format(days[days.length - 1], 'yyyy-MM-dd')

  const db = createServiceClient()
  const [web, appts, undated] = await Promise.all([
    db.from('web_bookings').select('source, service_name, customer_name, booking_date, booking_time, status, notes, paid_amount')
      .eq('organization_id', organization.id).neq('status', 'cancelled').gte('booking_date', from).lte('booking_date', to),
    db.from('appointments').select('starts_at, notes, customer:customers(name), service:services(name)')
      .eq('organization_id', organization.id).neq('status', 'cancelled')
      .gte('starts_at', fromZonedTime(`${from}T00:00:00`, tz).toISOString()).lte('starts_at', fromZonedTime(`${to}T23:59:59`, tz).toISOString()),
    db.from('web_bookings').select('id', { count: 'exact', head: true }).eq('organization_id', organization.id).eq('status', 'pending').is('booking_date', null),
  ])
  // Cobros sin fecha de servicio: se ven el día en que se pagaron
  const paidOnly = await db.from('web_bookings').select('source, service_name, customer_name, created_at')
    .eq('organization_id', organization.id).neq('status', 'cancelled').is('booking_date', null)
    .gte('created_at', fromZonedTime(`${from}T00:00:00`, tz).toISOString()).lte('created_at', fromZonedTime(`${to}T23:59:59`, tz).toISOString())

  const items: Item[] = [
    ...(web.data ?? []).map(r => {
      const site = siteForSource(network, r.source)
      const person = responsibleOf(r.notes)
      return { day: r.booking_date as string, time: r.booking_time ?? '', title: `${person && Number(r.paid_amount) === 0 ? '⏳ ' : ''}${r.service_name}${person ? ` (${person})` : ''}`, who: r.customer_name ?? '', siteKey: site?.key ?? null, color: site?.color ?? '#71717a' }
    }),
    ...(paidOnly.data ?? []).map(r => {
      const site = siteForSource(network, r.source)
      return { day: format(toZonedTime(new Date(r.created_at), tz), 'yyyy-MM-dd'), time: '', title: `💵 ${r.service_name}`, who: r.customer_name ?? '', siteKey: site?.key ?? null, color: site?.color ?? '#71717a' }
    }),
    // Las citas que nacieron de un cobro web ya salen arriba con su sitio: no se repiten
    ...(appts.data ?? []).filter(a => !a.notes?.startsWith('Reserva pagada desde el sitio')).map(a => {
      const local = toZonedTime(new Date(a.starts_at), tz)
      const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { name: string | null } | null
      return { day: format(local, 'yyyy-MM-dd'), time: format(local, 'HH:mm'), title: one(a.service)?.name ?? 'Cita', who: one(a.customer)?.name ?? '', siteKey: 'turno', color: '#7c3aed' }
    }),
  ].filter(i => !sitio || i.siteKey === sitio).sort((a, b) => a.time.localeCompare(b.time))

  const link = (month_: Date, s = sitio) => `/red?m=${format(month_, 'yyyy-MM')}${s ? `&sitio=${s}` : ''}`
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${on ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground'}`

  return (
    <div data-wide className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Calendario operativo</h1>
          <p className="text-[13px] text-muted-foreground capitalize">{network.name} · {format(month, 'MMMM yyyy', { locale: es })}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/red/links" className="rounded-lg border border-border px-3 py-1.5 font-medium">+ Link de pago</Link>
          <form action={sync}><button className="rounded-lg bg-violet-600 px-3 py-1.5 font-medium text-white">Sincronizar con Stripe</button></form>
          <Link href={link(addMonths(month, -1))} className="rounded-lg border border-border px-3 py-1.5">‹ Anterior</Link>
          <Link href={sitio ? `/red?sitio=${sitio}` : '/red'} className="rounded-lg border border-border px-3 py-1.5">Hoy</Link>
          <Link href={link(addMonths(month, 1))} className="rounded-lg border border-border px-3 py-1.5">Siguiente ›</Link>
        </div>
      </div>

      {synced && (
        <p className="rounded-lg border border-border px-3 py-2 text-sm">
          {synced === 'error'
            ? 'No se pudo leer Stripe. Revisa que este negocio tenga su cuenta conectada y que la llave permita leer pagos.'
            : `Cobros nuevos: ${synced.split('-')[0]}${Number(synced.split('-')[1]) ? ` · ${synced.split('-')[1]} sin sitio reconocido` : ''}.`}
        </p>
      )}
      <p className="text-xs text-muted-foreground">💵 = día en que se pagó (sin fecha de servicio).</p>

      {!diag && <Link href="/red?diag=1" className="inline-block text-xs text-muted-foreground underline underline-offset-4">¿Cobros sin sitio? Ver diagnóstico</Link>}
      {diag && (
        <div className="overflow-x-auto rounded-lg border border-border p-3 text-xs">
          <div className="mb-2 flex justify-between"><b>Cobros sin sitio reconocido (últimos 90 días)</b><Link href="/red" className="underline">Cerrar</Link></div>
          {!shapes ? <p className="text-destructive">No se pudo leer Stripe.</p> : (
            <table className="w-full text-left">
              <thead><tr className="text-muted-foreground"><th>Cobros</th><th>Regresa a</th><th>Payment Link</th><th>Campos (metadata)</th><th>Ejemplo de servicio</th></tr></thead>
              <tbody>{shapes.map((x, n) => <tr key={n} className="border-t border-border align-top"><td className="py-1">{x.count}</td><td>{x.returnsTo}</td><td>{x.paymentLink ? 'Sí' : 'No'}</td><td>{x.metadataKeys}</td><td>{x.service}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        <Link href={link(month, '')} className={chip(!sitio)}>Todos</Link>
        {network.sites.map(s => (
          <Link key={s.key} href={link(month, s.key)} className={chip(sitio === s.key)}>
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}
          </Link>
        ))}
        <Link href={link(month, 'turno')} className={chip(sitio === 'turno')}><span className="h-2 w-2 rounded-full bg-violet-600" />Agenda Turno</Link>
      </div>

      {(web.error || appts.error) && <p className="text-sm text-destructive">No se pudo cargar todo el calendario.</p>}
      {(undated.count ?? 0) > 0 && (
        <Link href="/reservas-web" className="block rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {undated.count} cobros sin fecha por agendar →
        </Link>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <div className="grid min-w-[840px] grid-cols-7">
          {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => <div key={d} className="border-b border-border bg-muted/30 py-1.5 text-center text-xs text-muted-foreground">{d}</div>)}
          {days.map(d => {
            const key = format(d, 'yyyy-MM-dd')
            const list = items.filter(i => i.day === key)
            return (
              <div key={key} className={`min-h-[96px] space-y-1 border-b border-r border-border p-1.5 ${isSameMonth(d, month) ? '' : 'opacity-40'}`}>
                <span className={`inline-grid h-6 w-6 place-items-center rounded-full text-[13px] ${key === today ? 'bg-primary text-white' : ''}`}>{format(d, 'd')}</span>
                {list.map((i, n) => (
                  <div key={n} title={`${i.time} ${i.title} ${i.who}`} className="flex items-center gap-1 rounded bg-muted/50 px-1 py-0.5 text-[11px]" style={{ borderLeft: `3px solid ${i.color}` }}>
                    {i.siteKey && i.siteKey !== 'turno' && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={siteLogo(i.siteKey)} alt="" className="h-3.5 w-3.5 shrink-0 rounded-sm" />
                    )}
                    <span className="truncate">{i.time} {i.title}{i.who ? ` · ${i.who}` : ''}</span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { redirect } from 'next/navigation'
import { networkFor } from '@/lib/network'
import { format, startOfMonth, endOfMonth } from 'date-fns'
import { es } from 'date-fns/locale'
import { fromZonedTime, toZonedTime } from 'date-fns-tz'
import { Suspense } from 'react'
import { AppointmentsList } from './appointment-list'
import { NewAppointmentDialog } from './new-appointment-dialog'
import { CalendarView } from './calendar-view'
import { DayView } from './day-view'
import { PaymentSuccessToast } from './payment-success-toast'
import { GettingStartedServer } from '@/components/dashboard/getting-started-server'
import { staffLabel as getStaffLabel } from '@/lib/business-type'
import { hasCapability, getProfile } from '@/lib/profiles/registry'
import type { Appointment } from '@/types/database'
import { organizationIdOf } from '@/lib/auth-claims'

interface Props {
  searchParams: Promise<{ view?: string; date?: string }>
}

export default async function AppointmentsPage({ searchParams }: Props) {
  const params = await searchParams
  const { view = 'calendar', date } = params

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Negocios de pedidos y delivery no usan agenda: su pantalla principal es Pedidos
  const { data: orgType } = await createServiceClient().from('organizations').select('business_type, slug').eq('id', organizationIdOf(user)).single()
  // Red de sitios (CMC): al abrir el panel se llega al calendario operativo; Citas se abre desde el menú (?view=)
  if (!params.view && !params.date && networkFor(orgType?.slug)) redirect('/red')
  if (orgType && !hasCapability(orgType.business_type, 'appointments')) {
    redirect(hasCapability(orgType.business_type, 'reservations') ? '/reservas' : hasCapability(orgType.business_type, 'events') ? '/inscritos' : hasCapability(orgType.business_type, 'lab-orders') ? '/lab/orders' : '/orders')
  }

  const service = createServiceClient()
  const organizationId = organizationIdOf(user)
  if (!organizationId) redirect('/login')

  const { data: orgTz } = await service.from('organizations').select('timezone').eq('id', organizationId).single()
  const tz = orgTz?.timezone || 'America/Mexico_City'

  // Si viene ?date=YYYY-MM-DD desde el calendario, mostrar ese día; si no, hoy
  // en la zona horaria del negocio (new Date() del servidor no sirve: en un
  // host en UTC, "hoy" ya puede ser mañana según la hora local en México).
  const today = date ? new Date(`${date}T12:00:00`) : toZonedTime(new Date(), tz)
  const startOfDay = date ? fromZonedTime(`${date}T00:00:00`, tz) : fromZonedTime(format(today, 'yyyy-MM-dd') + 'T00:00:00', tz)
  const endOfDay   = date ? fromZonedTime(`${date}T23:59:59.999`, tz) : fromZonedTime(format(today, 'yyyy-MM-dd') + 'T23:59:59.999', tz)

  // For calendar/day views — fetch whole month
  const monthStart = startOfMonth(today).toISOString()
  const monthEnd   = endOfMonth(today).toISOString()

  // Single parallel batch — today's list is derived from the month fetch below
  const [
    { data: monthApts },
    { data: staff },
    { data: services },
    { data: customers },
    { data: org },
  ] = await Promise.all([
    service
      .from('appointments')
      .select('*, customer:customers(name,phone), staff:staff(name), service:services(name,duration_minutes,price), confirmation_status')
      .eq('organization_id', organizationId)
      .gte('starts_at', monthStart)
      .lte('starts_at', monthEnd)
      .order('starts_at'),
    service.from('staff').select('id, name').eq('organization_id', organizationId).eq('is_active', true),
    service.from('services').select('id, name, duration_minutes, price').eq('organization_id', organizationId).eq('is_active', true),
    service.from('customers').select('id, name, phone').eq('organization_id', organizationId).order('name'),
    service.from('organizations').select('business_type').eq('id', organizationId).single(),
  ])

  const staffLabel = getStaffLabel(org?.business_type)

  const allApts = (monthApts ?? []) as Appointment[]
  const list = allApts.filter(a => {
    const t = new Date(a.starts_at).getTime()
    return t >= startOfDay.getTime() && t <= endOfDay.getTime()
  })

  const cntConfirmed  = list.filter(a => a.status === 'confirmed' && a.confirmation_status === 'confirmed').length
  const cntPending    = list.filter(a => a.status === 'confirmed' && (a.confirmation_status === 'pending' || a.confirmation_status === 'risk')).length
  const cntCompleted  = list.filter(a => a.status === 'completed').length
  const cntCancelled  = list.filter(a => a.status === 'cancelled' || (a.status === 'confirmed' && a.confirmation_status === 'declined')).length

  return (
    <div data-wide className="space-y-6">
      <Suspense fallback={null}>
        <PaymentSuccessToast />
      </Suspense>

      <Suspense fallback={null}>
        <GettingStartedServer />
      </Suspense>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold text-foreground tracking-tight">{getProfile(org?.business_type).capabilities.has('properties') ? 'Reservas' : 'Citas'}</h1>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
            <p className="text-[13px] text-muted-foreground capitalize">
              {format(today, "EEEE d 'de' MMMM yyyy", { locale: es })}
            </p>
            {date && (
              <a
                href="?view=list"
                className="inline-flex items-center gap-1.5 text-[12px] font-medium px-3 py-1 rounded-lg bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20 transition-colors"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
                Volver a hoy
              </a>
            )}
          </div>
        </div>
        <NewAppointmentDialog
          organizationId={organizationId}
          staff={staff ?? []}
          services={(services ?? []) as { id: string; name: string; duration_minutes: number; price: number | null }[]}
          customers={customers ?? []}
        />
      </div>

      {/* View tabs */}
      <div className="flex gap-1 border-b border-border overflow-x-auto">
        {[
          { key: 'calendar', label: 'Calendario' },
          { key: 'list',     label: 'Lista' },
          { key: 'day',      label: 'Por hora' },
        ].map(v => (
          <a
            key={v.key}
            href={`?view=${v.key}${date ? `&date=${date}` : ''}`}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
              view === v.key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {v.label}
          </a>
        ))}
      </div>

      {/* ── LIST VIEW ── */}
      {view === 'list' && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Confirmadas',   value: cntConfirmed, color: 'text-emerald-500' },
              { label: 'Sin confirmar', value: cntPending,   color: 'text-sky-500'     },
              { label: 'Completadas',   value: cntCompleted, color: 'text-foreground'  },
              { label: 'Canceladas',    value: cntCancelled, color: 'text-destructive' },
            ].map(s => (
              <div key={s.label} className="rounded-lg border border-border bg-card px-5 py-4">
                <p className="text-[11px] font-medium text-muted-foreground/60 uppercase tracking-widest mb-2">{s.label}</p>
                <p className={`text-[28px] font-semibold ${s.color}`}>{s.value}</p>
              </div>
            ))}
          </div>

          <AppointmentsList list={list} staffLabel={staffLabel} customerLabel={getProfile(org?.business_type).customerLabel?.singular} />
        </>
      )}

      {/* ── DAY VIEW ── */}
      {view === 'day' && (
        <DayView key={format(today, 'yyyy-MM-dd')} appointments={allApts as Parameters<typeof DayView>[0]['appointments']} initialDate={today} />
      )}

      {/* ── CALENDAR VIEW ── */}
      {view === 'calendar' && (
        <CalendarView appointments={allApts} />
      )}
    </div>
  )
}

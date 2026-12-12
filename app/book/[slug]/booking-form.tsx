'use client'

import { useState, useEffect } from 'react'
import { fmtMoney } from '@/lib/currency'
import { format, addDays, startOfDay } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { COUNTRIES, DEFAULT_COUNTRY, buildPhone, displayPhone, to12h } from '@/lib/booking-format'
import { formatMxPhone } from '@/lib/phone-format'

interface Service { id: string; name: string; duration_minutes: number; price: number | null; description: string | null; image_url?: string | null }
interface Staff { id: string; name: string }

interface Props {
  org: { id: string; name: string; whatsapp_number: string; slug: string }
  services: Service[]
  staff: Staff[]
  accent: string
  ctaLabel: string
  staffTitle: string
  pricesFrom: boolean
  depositAmount: number | null
  /** staff_id → servicios que sí hace (si no aparece, hace todos) */
  staffServices?: Record<string, string[]>
  currency?: string
  /** Limpieza de propiedades: pide propiedad y hora límite de entrega */
  propertyMode?: boolean
  host?: { name: string; phone: string; properties: { id: string; name: string; zone: string | null }[] } | null
}

const DAYS_AHEAD = 14

export function BookingForm({ org, services, staff, accent, ctaLabel, staffTitle, pricesFrom, depositAmount, currency = 'mxn', staffServices = {}, propertyMode = false, host = null }: Props) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)
  const [serviceId, setServiceId] = useState('')
  // En limpieza se empieza con "Cualquiera disponible"
  const [staffId, setStaffId] = useState(propertyMode ? 'any' : '')
  const [assigned, setAssigned] = useState('')
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [slots, setSlots] = useState<string[]>([])
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [name, setName] = useState(host?.name ?? '')
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY)
  const [phone, setPhone] = useState(host ? host.phone.slice(-10) : '')
  const [propertyId, setPropertyId] = useState(host?.properties[0]?.id ?? '')
  const [propertyName, setPropertyName] = useState('')
  const [propertyZone, setPropertyZone] = useState('')
  const [deadline, setDeadline] = useState('15:00')
  const [weekOffset, setWeekOffset] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const selectedService = services.find(s => s.id === serviceId)
  const selectedStaff   = staff.find(s => s.id === staffId) ?? (assigned ? { id: '', name: assigned } : undefined)
  // Solo los profesionales que hacen el servicio elegido (sin límites configurados = todos)
  const canDo = (staffId: string, svcId: string) => !staffServices[staffId] || staffServices[staffId].includes(svcId)
  const eligible = serviceId ? staff.filter(s => canDo(s.id, serviceId)) : staff

  // Teléfono completo en dígitos (lada + número) — '' mientras no sea válido
  const fullPhone = buildPhone(countryCode, phone)

  // Available dates grid (14 days from today)
  const today = startOfDay(new Date())
  const dates = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i + 1))
  const visibleDates = dates.slice(weekOffset * 7, weekOffset * 7 + 7)

  // Fetch slots when date + service + staff selected — server-side calculation
  // (respects time blocks, org timezone, and never exposes appointment data)
  useEffect(() => {
    if (!selectedDate || !serviceId || !staffId) { setSlots([]); return }

    setLoadingSlots(true)
    setSelectedSlot('')

    const dateStr = format(selectedDate, 'yyyy-MM-dd')
    const params = new URLSearchParams({ slug: org.slug, staff: staffId, service: serviceId, date: dateStr, ...(propertyMode && deadline ? { deadline } : {}) })
    let cancelled = false

    fetch(`/api/booking/slots?${params}`)
      .then(r => r.json())
      .then(data => {
        if (cancelled) return
        setSlots(data.slots ?? [])
        setLoadingSlots(false)
      })
      .catch(() => {
        if (cancelled) return
        setSlots([])
        setLoadingSlots(false)
      })

    return () => { cancelled = true }
  }, [selectedDate, serviceId, staffId, deadline]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleConfirm() {
    if (!selectedDate || !selectedSlot || !serviceId || !staffId || !name.trim() || !fullPhone) return
    setSubmitting(true)
    setSubmitError('')

    try {
      const res = await fetch('/api/booking/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: org.slug,
          service_id: serviceId,
          staff_id: staffId,
          date: format(selectedDate, 'yyyy-MM-dd'),
          slot: selectedSlot,
          customer_name: name.trim(),
          customer_phone: fullPhone,
          ...(propertyMode ? { deadline, property_id: propertyId || undefined, property_name: propertyId ? undefined : propertyName.trim(), property_zone: propertyId ? undefined : propertyZone.trim() } : {}),
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.ok) {
        setSubmitError(data?.error ?? 'No se pudo agendar tu cita. Intenta de nuevo.')
        setSubmitting(false)
        return
      }
      if (propertyMode && data.staffName) setAssigned(data.staffName)
      if (data.requiresPayment && data.checkoutUrl) {
        window.location.href = data.checkoutUrl
        return
      }
      setStep(4)
    } catch {
      setSubmitError('No se pudo conectar con el servidor. Intenta de nuevo.')
      setSubmitting(false)
    }
  }

  const canGoNext1 = !!serviceId && !!staffId
  const hasProperty = !propertyMode || !!propertyId || !!propertyName.trim()
  const canGoNext2 = !!selectedDate && !!selectedSlot && (!propertyMode || !!deadline)
  const canSubmit  = !!name.trim() && !!fullPhone && hasProperty && !submitting

  return (
    <div className="space-y-6">
      {/* Progress bar */}
      {step !== 4 && (
      <div className="flex items-center gap-2">
        {([1, 2, 3] as const).map((s, i) => (
          <div key={s} className="flex items-center gap-2 flex-1">
            <div className="flex items-center gap-1.5">
              <div
                className="h-6 w-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 transition-colors"
                style={step >= s ? { background: accent, color: 'white' } : { background: '#27272a', color: '#71717a' }}
              >
                {s}
              </div>
              <span className="text-xs hidden sm:block" style={{ color: step >= s ? 'white' : '#71717a' }}>
                {s === 1 ? 'Servicio' : s === 2 ? 'Fecha' : 'Datos'}
              </span>
            </div>
            {i < 2 && (
              <div className="flex-1 h-px" style={{ background: step > s ? accent : '#27272a' }} />
            )}
          </div>
        ))}
      </div>
      )}
      {/* Step 1 — Servicio y profesional */}
      {step === 1 && (
        <div className="space-y-4">
          {propertyMode && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Propiedad</p>
              {!!host?.properties.length && (
                <div className="flex flex-wrap gap-2">
                  {[...host.properties, { id: '', name: 'Otra', zone: null }].map(p => (
                    <button key={p.id || 'new'} type="button" onClick={() => setPropertyId(p.id)}
                      className={`px-3 py-1.5 rounded-full border text-sm ${propertyId === p.id ? 'text-white' : 'border-zinc-700 text-zinc-400'}`}
                      style={propertyId === p.id ? { borderColor: accent, background: `${accent}22` } : {}}>
                      {p.name}{p.zone ? ` · ${p.zone}` : ''}
                    </button>
                  ))}
                </div>
              )}
              {!propertyId && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <input value={propertyName} onChange={e => setPropertyName(e.target.value)} maxLength={80} placeholder="Nombre de la propiedad" className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-1" />
                  <input value={propertyZone} onChange={e => setPropertyZone(e.target.value)} maxLength={60} placeholder="Zona (ej. Versalles)" className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-1" />
                </div>
              )}
            </div>
          )}
          {depositAmount != null && (
            <div
              className="rounded-xl border px-4 py-3 text-xs text-zinc-300"
              style={{ borderColor: `${accent}55`, background: `${accent}14` }}
            >
              Para apartar tu espacio se cobra un anticipo de{' '}
              <span className="font-semibold text-white">{fmtMoney(depositAmount, currency)}</span> al confirmar la cita.
            </div>
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium">Servicio</p>
            <div className="grid gap-2">
              {services.map(s => (
                <button
                  key={s.id}
                  onClick={() => { setServiceId(s.id); if (staffId && staffId !== 'any' && !canDo(staffId, s.id)) setStaffId(propertyMode ? 'any' : '') }}
                  className={`w-full text-left rounded-xl border transition-colors overflow-hidden flex items-stretch ${
                    serviceId === s.id
                      ? 'border-opacity-100 text-white'
                      : 'border-zinc-800 text-zinc-300 hover:border-zinc-600'
                  }`}
                  style={serviceId === s.id ? { borderColor: accent, background: `${accent}18` } : {}}
                >
                  {s.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.image_url} alt={s.name} className="w-24 sm:w-28 object-cover shrink-0" />
                  )}
                  <div className="flex-1 min-w-0 px-4 py-3">
                    <div className="flex justify-between items-center gap-3">
                      <span className="font-medium text-sm">{s.name}</span>
                      <span className="text-xs text-zinc-500 shrink-0">
                        {/* services.price es numeric — Supabase lo manda como string ("0.00"),
                            así que un chequeo truthy no detecta servicios gratis */}
                        {s.duration_minutes} min{Number(s.price) > 0 ? ` · ${pricesFrom ? 'desde ' : ''}${fmtMoney(Number(s.price), currency)}` : ''}
                      </span>
                    </div>
                    {serviceId === s.id && s.description && (
                      <p className="mt-1.5 text-xs text-zinc-400">{s.description}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {serviceId && eligible.length === 0 && (
            <p className="text-sm text-amber-400">Por ahora ningún profesional ofrece este servicio. Elige otro.</p>
          )}

          {eligible.length > 1 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">{staffTitle}</p>
              <div className="flex flex-wrap gap-2">
                {[...(propertyMode ? [{ id: 'any', name: 'Cualquiera disponible' }] : []), ...eligible].map(s => (
                  <button
                    key={s.id}
                    onClick={() => setStaffId(s.id)}
                    className={`px-3 py-1.5 rounded-full border text-sm transition-colors ${
                      staffId === s.id ? 'text-white' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                    }`}
                    style={staffId === s.id ? { borderColor: accent, background: `${accent}22`, color: 'white' } : {}}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Auto-select if only one staff */}
          {eligible.length === 1 && !staffId && (
            <button className="hidden" onClick={() => setStaffId(eligible[0].id)} ref={el => { if (el) el.click() }} />
          )}

          <button
            disabled={!canGoNext1 || !hasProperty}
            onClick={() => { if (eligible.length === 1 && staffId !== 'any') setStaffId(eligible[0].id); setStep(2) }}
            className="w-full py-3 rounded-xl font-semibold text-sm transition-opacity disabled:opacity-40 text-white"
            style={{ background: accent }}
          >
            Continuar
          </button>
        </div>
      )}

      {/* Step 2 — Fecha y horario */}
      {step === 2 && (
        <div className="space-y-4">
          <button onClick={() => setStep(1)} className="flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-300">
            <ChevronLeft className="h-4 w-4" />{selectedService?.name}
          </button>

          {/* Date grid */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Fecha</p>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setWeekOffset(p => Math.max(0, p - 1))}
                  disabled={weekOffset === 0}
                  className="p-1 rounded-md text-zinc-500 hover:text-zinc-300 disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setWeekOffset(p => p + 1)}
                  disabled={(weekOffset + 1) * 7 >= DAYS_AHEAD}
                  className="p-1 rounded-md text-zinc-500 hover:text-zinc-300 disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {visibleDates.map(d => {
                const isSelected = selectedDate && format(d, 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd')
                return (
                  <button
                    key={d.toISOString()}
                    onClick={() => { setSelectedDate(d); setSelectedSlot('') }}
                    className={`flex flex-col items-center py-2.5 px-1 rounded-xl text-center transition-colors ${
                      isSelected ? 'text-white' : 'border border-zinc-800 text-zinc-400 hover:border-zinc-600'
                    }`}
                    style={isSelected ? { background: accent } : {}}
                  >
                    <span className="text-[10px] uppercase">{format(d, 'EEE', { locale: es })}</span>
                    <span className="text-sm font-semibold mt-0.5">{format(d, 'd')}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {propertyMode && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">¿A qué hora debe estar lista?</span>
              <input type="time" value={deadline} onChange={e => setDeadline(e.target.value)} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:ring-1" />
              <span className="mt-1 block text-xs text-zinc-500">Solo te mostramos horarios que terminan antes de esa hora.</span>
            </label>
          )}

          {/* Time slots */}
          {selectedDate && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Horario disponible</p>
              {loadingSlots ? (
                <p className="text-sm text-zinc-500">Buscando disponibilidad...</p>
              ) : slots.length === 0 ? (
                <div className="space-y-3">
                  <p className="text-sm text-zinc-500">
                    {propertyMode
                      ? `${staffId !== 'any' && selectedStaff ? `${selectedStaff.name} no tiene` : 'No hay'} un horario en el que alcance${selectedService ? ` un servicio de ${selectedService.duration_minutes >= 60 ? `${+(selectedService.duration_minutes / 60).toFixed(1)} h` : `${selectedService.duration_minutes} min`}` : ''} con entrega a las ${to12h(deadline)}. ${staffId !== 'any' ? 'Busca con todo el equipo, o prueba' : 'Prueba'} una hora límite más tarde u otro día.`
                      : 'Sin horarios disponibles para este día. Elige otra fecha.'}
                  </p>
                  {propertyMode && staffId !== 'any' && (
                    <button type="button" onClick={() => setStaffId('any')} className="w-full rounded-xl border py-2.5 text-sm font-medium text-white" style={{ borderColor: accent, background: `${accent}22` }}>
                      Ver horarios con cualquiera disponible
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {slots.map(slot => (
                    <button
                      key={slot}
                      onClick={() => setSelectedSlot(slot)}
                      className={`py-2 rounded-lg text-sm font-medium border transition-colors ${
                        selectedSlot === slot ? 'text-white' : 'border-zinc-800 text-zinc-300 hover:border-zinc-600'
                      }`}
                      style={selectedSlot === slot ? { borderColor: accent, background: `${accent}22`, color: 'white' } : {}}
                    >
                      {to12h(slot)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            disabled={!canGoNext2}
            onClick={() => setStep(3)}
            className="w-full py-3 rounded-xl font-semibold text-sm transition-opacity disabled:opacity-40 text-white"
            style={{ background: accent }}
          >
            Continuar
          </button>
        </div>
      )}

      {/* Step 3 — Datos y confirmación */}
      {step === 3 && (
        <div className="space-y-4">
          <button onClick={() => setStep(2)} className="flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-300">
            <ChevronLeft className="h-4 w-4" />
            {selectedDate && `${format(selectedDate, "EEE d MMM", { locale: es })} a las ${to12h(selectedSlot)}`}
          </button>

          {/* Resumen */}
          <div className="rounded-xl border border-zinc-800 p-4 space-y-1 text-sm">
            <p className="font-medium">{selectedService?.name}</p>
            <p className="text-zinc-500">
              {selectedDate && format(selectedDate, "EEEE d 'de' MMMM", { locale: es })} · {to12h(selectedSlot)}
              {selectedStaff ? ` · ${selectedStaff.name}` : ''}
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium mb-1.5">Tu nombre</p>
              <input
                type="text"
                placeholder="Ana García"
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-1"
                style={{ '--tw-ring-color': accent } as React.CSSProperties}
              />
            </div>
            <div>
              <p className="text-sm font-medium mb-1.5">Tu WhatsApp</p>
              <div className="flex gap-2">
                <select
                  aria-label="Lada del país"
                  value={countryCode}
                  onChange={e => setCountryCode(e.target.value)}
                  className="w-[8.5rem] shrink-0 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:ring-1"
                  style={{ '--tw-ring-color': accent } as React.CSSProperties}
                >
                  {COUNTRIES.map(c => (
                    <option key={c.code} value={c.code}>+{c.code} {c.label}</option>
                  ))}
                </select>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder={countryCode === '52' ? '123 456 7890' : 'Número'}
                  value={phone}
                  onChange={e => setPhone(countryCode === '52' ? formatMxPhone(e.target.value) : e.target.value)}
                  className="min-w-0 flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-1"
                  style={{ '--tw-ring-color': accent } as React.CSSProperties}
                />
              </div>
              {phone.trim() && !fullPhone && (
                <p className="mt-1.5 text-xs text-amber-400">
                  {countryCode === '52' ? 'Escribe los 10 dígitos de tu número.' : 'Revisa que el número esté completo.'}
                </p>
              )}
            </div>
          </div>

          {submitError && (
            <p className="text-sm text-red-400 text-center">{submitError}</p>
          )}

          <button
            disabled={!canSubmit}
            onClick={handleConfirm}
            className="w-full py-3.5 rounded-xl font-semibold text-sm transition-opacity disabled:opacity-40 text-white flex items-center justify-center gap-2"
            style={{ background: accent }}
          >
            {submitting ? 'Agendando...' : ctaLabel}
          </button>

          <p className="text-xs text-zinc-600 text-center">
            Tu cita queda confirmada al instante. Te avisamos por WhatsApp.
          </p>
        </div>
      )}

      {/* Step 4 — Confirmación */}
      {step === 4 && (
        <div className="space-y-4 text-center py-6">
          <div
            className="h-14 w-14 rounded-full flex items-center justify-center mx-auto"
            style={{ background: `${accent}22`, color: accent }}
          >
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </div>
          <div>
            <p className="text-lg font-semibold text-white">¡Cita confirmada!</p>
            <p className="text-sm text-zinc-400 mt-1">
              {selectedService?.name} · {selectedDate && format(selectedDate, "EEEE d 'de' MMMM", { locale: es })} a las {to12h(selectedSlot)}
              {selectedStaff ? ` · ${selectedStaff.name}` : ''}
            </p>
          </div>
          <p className="text-xs text-zinc-600">
            Te mandamos la confirmación por WhatsApp al {displayPhone(countryCode, phone)}.
          </p>
        </div>
      )}
    </div>
  )
}

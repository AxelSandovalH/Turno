import { describe, expect, it } from 'vitest'
import { cleanMxPhone, confirmationText, formatFolio, parseFolio, reminderText, reminderTimes } from '../lib/events-free'

describe('folio', () => {
  it('formatea con prefijo y 4 dígitos', () => {
    expect(formatFolio('KS', 1)).toBe('KS-0001')
    expect(formatFolio('KS', 512)).toBe('KS-0512')
  })
  it('entiende el folio escrito de varias formas', () => {
    for (const v of ['KS-0007', 'ks-7', 'ks 0007', '7', '0007']) expect(parseFolio(v, 'KS')).toBe(7)
    for (const v of ['AB-0007', '', 'KS-', '0', 'hola']) expect(parseFolio(v, 'KS')).toBeNull()
  })
})

describe('WhatsApp a 10 dígitos', () => {
  it('acepta 10 dígitos con formato o con +52', () => {
    expect(cleanMxPhone('314 123-4567')).toBe('3141234567')
    expect(cleanMxPhone('+52 314 123 4567')).toBe('3141234567')
    expect(cleanMxPhone('5213141234567')).toBe('3141234567')
  })
  it('rechaza lo demás', () => {
    for (const v of ['314123456', '31412345678', '', 'abc']) expect(cleanMxPhone(v)).toBeNull()
  })
})

describe('recordatorios', () => {
  it('evento a las 10:00: día anterior 10:00 y mismo día 8:00 (hora de Manzanillo)', () => {
    const t = reminderTimes('2026-12-20T16:00:00.000Z')
    expect(t.dayBefore.toISOString()).toBe('2026-12-19T16:00:00.000Z')
    expect(t.second.toISOString()).toBe('2026-12-20T14:00:00.000Z')
    expect(t.secondKind).toBe('morning')
  })
  it('Kilómetros de Sonrisas (llegada 6:15): sábado 19 a las 10:00 y a las 20:00', () => {
    const t = reminderTimes('2026-12-20T12:15:00.000Z')
    expect(t.dayBefore.toISOString()).toBe('2026-12-19T16:00:00.000Z')
    expect(t.second.toISOString()).toBe('2026-12-20T02:00:00.000Z')
    expect(t.secondKind).toBe('night')
  })
})

describe('textos de WhatsApp', () => {
  const ev = {
    title: 'Kilómetros de Sonrisas 2026', event_date: '2026-12-20T12:15:00.000Z', location: 'Unidad Deportiva 5 de Mayo, Manzanillo, Colima',
    schedule_note: 'Llegada y colecta: 6:15 a. m. Reto: 7:00 a 8:00 a. m.', entry_note: 'un juguete nuevo, no bélico y sin pilas', raffle_note: 'más de 15 premios',
  }
  it('confirmación con folio, rifa, fecha, horario, lugar y juguete', () => {
    const t = confirmationText('Ana López', 'KS-0001', ev, 1)
    expect(t).toContain('¡Hola Ana! Ya estás registrado en *Kilómetros de Sonrisas 2026* 🎄')
    expect(t).toContain('Tu folio es *KS-0001*: es tu boleto para la rifa de más de 15 premios. Guárdalo y preséntalo el domingo 20 de diciembre. Para recibir el premio debes estar presente hasta el final del evento.')
    expect(t).toContain('Llegada y colecta: 6:15 a. m. Reto: 7:00 a 8:00 a. m.')
    expect(t).toContain('Lugar: Unidad Deportiva 5 de Mayo')
    expect(t).toContain('Recuerda llevar un juguete nuevo, no bélico y sin pilas.')
    expect(confirmationText('Ana López', 'KS-0001', ev, 3)).toContain('(registro para 3 personas)')
  })
  it('recordatorios con folio y lugar', () => {
    expect(reminderText('day_before', 'Ana López', 'KS-0001', ev)).toMatch(/Mañana, domingo 20 de diciembre[\s\S]*KS-0001[\s\S]*Unidad Deportiva/)
    expect(reminderText('night', 'Ana López', 'KS-0001', ev)).toMatch(/Mañana temprano[\s\S]*KS-0001[\s\S]*6:15/)
  })

  // Sin rifa es una lista de reserva (p. ej. el evento de fin de año): sin juguete ni premio
  const lista = {
    title: 'Harmony & Mantra Raves', event_date: '2027-01-01T03:00:00.000Z', location: 'Manzanillo, Colima',
    schedule_note: 'Desde las 9:00 p. m.', entry_note: 'Reserva gratuita con acceso por folio QR', raffle_note: null,
  }
  it('reserva sin rifa: folio y entrada, sin juguete ni premio', () => {
    const t = confirmationText('Ana López', 'HM-0001', lista, 2)
    expect(t).toContain('¡Hola Ana! Ya tienes tu lugar en *Harmony & Mantra Raves* 🪩')
    expect(t).toContain('Tu folio es *HM-0001* (reserva para 2 personas). Guárdalo y preséntalo en la entrada el')
    expect(t).toContain('Reserva gratuita con acceso por folio QR')
    expect(t).not.toMatch(/rifa|premio|juguete/i)
    const r = reminderText('day_before', 'Ana López', 'HM-0001', lista)
    expect(r).toMatch(/Mañana[\s\S]*HM-0001[\s\S]*Preséntalo en la entrada/)
    expect(r).not.toMatch(/rifa|premio|juguete/i)
  })
})

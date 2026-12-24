import { beforeEach, describe, expect, it, vi } from 'vitest'

const send = vi.fn()
vi.mock('@/lib/resend', () => ({ resend: { emails: { send } }, FROM: 'QuickTurno <equipo@quickturno.app>' }))

const receipt = { business: 'Club <b>', name: 'Ana', email: 'a@x.com', title: 'Sunrise', when: 'sábado', place: 'Cabo', code: 'GC-ABC123', qty: 2, total: 3380, paid: 1690 }

describe('correo de experiencias', () => {
  beforeEach(() => send.mockReset())

  it('muestra folio, pagado y saldo, y escapa el HTML', async () => {
    const { experienceEmail } = await import('../lib/experience-email')
    const { html } = experienceEmail(receipt)
    expect(html).toContain('GC-ABC123')
    expect(html).toContain('$1,690')
    expect(html).toContain('Saldo por pagar')
    expect(html).not.toContain('<b>Club')
    expect(experienceEmail({ ...receipt, paid: 3380 }).html).not.toContain('Saldo por pagar')
  })

  it('incluye la fecha límite del saldo y las políticas', async () => {
    const { experienceEmail } = await import('../lib/experience-email')
    const { html } = experienceEmail({ ...receipt, balanceDue: '17 de enero', payUrl: 'https://club.com/?saldo=GC-ABC123', notes: 'Trae toalla', policies: ['No reembolsable <x>'] })
    expect(html).toContain('17 de enero')
    expect(html).toContain('https://club.com/?saldo=GC-ABC123')
    expect(html).toContain('Trae toalla')
    expect(html).toContain('No reembolsable &lt;x&gt;')
  })

  it('usa el remitente del negocio y reply-to', async () => {
    send.mockResolvedValue({})
    const { sendExperienceEmail } = await import('../lib/experience-email')
    await sendExperienceEmail(receipt, { from: 'Club <reservas@club.com>', replyTo: 'hola@club.com' })
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ from: 'Club <reservas@club.com>', replyTo: 'hola@club.com' }))
  })

  it('si el dominio propio falla, reenvía con el de QuickTurno', async () => {
    send.mockRejectedValueOnce(new Error('domain not verified')).mockResolvedValueOnce({})
    const { sendExperienceEmail } = await import('../lib/experience-email')
    await sendExperienceEmail(receipt, { from: 'Club <reservas@club.com>' })
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1][0].from).toBe('QuickTurno <equipo@quickturno.app>')
  })

  it('ignora remitentes con formato raro', async () => {
    send.mockResolvedValue({})
    const { sendExperienceEmail } = await import('../lib/experience-email')
    await sendExperienceEmail(receipt, { from: 'x\r\nBcc: y@z.com', replyTo: 'no es correo' })
    expect(send.mock.calls[0][0].from).toBe('QuickTurno <equipo@quickturno.app>')
    expect(send.mock.calls[0][0].replyTo).toBeUndefined()
  })

  it('sale en inglés cuando la reserva se hizo en inglés', async () => {
    const { experienceEmail } = await import('../lib/experience-email')
    const { subject, html } = experienceEmail({ ...receipt, lang: 'en' })
    expect(subject).toBe('Booking confirmed · Sunrise')
    expect(html).toContain('Balance due')
    expect(html).not.toContain('Saldo por pagar')
  })
})

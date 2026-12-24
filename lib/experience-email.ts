import { resend, FROM } from '@/lib/resend'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ENTITIES[c])
const money = (n: number) => `$${Number(n).toLocaleString('es-MX')}`

export interface ExperienceReceipt {
  business: string; name: string; email: string; title: string; when: string; place: string | null
  code: string; qty: number; total: number; paid: number
  balanceDue?: string; payUrl?: string; notes?: string; policies?: string[]
}
export interface Sender { from?: string; replyTo?: string }

// "Nombre <correo@dominio.com>" o solo el correo; sin saltos de línea ni caracteres que inyecten cabeceras
const ADDRESS = /^[^<>\r\n]{1,80} <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>$|^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/

export function experienceEmail(r: ExperienceReceipt) {
  const due = Math.max(0, r.total - r.paid)
  const row = (k: string, v: string) => `<tr><td style="padding:6px 0;color:#8a6b72">${k}</td><td style="padding:6px 0;text-align:right">${v}</td></tr>`
  return {
    subject: `Reserva confirmada · ${r.title}`,
    html: `<div style="font-family:Georgia,serif;max-width:480px;margin:auto;color:#3a2a2c">
<h2 style="color:#96485a;font-weight:500">${esc(r.business)}</h2>
<p>¡Hola ${esc(r.name)}! Tu lugar en <b>${esc(r.title)}</b> está confirmado.</p>
<p style="font-size:26px;letter-spacing:3px;border:2px dashed #c98a93;border-radius:12px;text-align:center;padding:12px;color:#96485a">${esc(r.code)}</p>
<table style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">
${row('Fecha', esc(r.when))}${r.place ? row('Lugar', esc(r.place)) : ''}${row('Lugares', String(r.qty))}${row('Pagado', money(r.paid))}${due > 0 ? row('Saldo por pagar', `<b>${money(due)}</b>`) : ''}${due > 0 && r.balanceDue ? row('Liquidar a más tardar', esc(r.balanceDue)) : ''}
</table>
${due > 0 && r.payUrl ? `<p style="text-align:center"><a href="${esc(r.payUrl)}" style="background:#96485a;color:#fff;text-decoration:none;border-radius:24px;padding:12px 24px;font-family:Arial,sans-serif;font-size:14px">Pagar mi saldo en línea</a></p>
<p style="font-size:13px;text-align:center">También puedes pagarlo por transferencia bancaria: pídenos los datos respondiendo a este correo.</p>` : ''}${r.notes ? `
<p style="font-size:14px"><b>Antes de venir:</b> ${esc(r.notes)}</p>` : ''}
<p style="font-size:14px">Presenta tu folio el día de la experiencia.</p>${r.policies?.length ? `
<ul style="color:#8a6b72;font-size:12px;padding-left:18px">${r.policies.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
<p style="color:#8a6b72;font-size:13px">Si necesitas algo, responde a este correo.</p></div>`,
  }
}

/** Con remitente propio del negocio; si su dominio aún no está verificado en Resend, cae al de QuickTurno sin perder el correo. */
export async function sendExperienceEmail(r: ExperienceReceipt, sender: Sender = {}) {
  const { subject, html } = experienceEmail(r)
  const replyTo = sender.replyTo && ADDRESS.test(sender.replyTo) ? sender.replyTo : undefined
  const own = sender.from && ADDRESS.test(sender.from) ? sender.from : undefined
  try {
    await resend.emails.send({ from: own ?? FROM, to: r.email, subject, html, replyTo })
  } catch (err) {
    if (!own) throw err
    console.error('[experiences] remitente propio falló, uso el de QuickTurno', err)
    await resend.emails.send({ from: FROM, to: r.email, subject, html, replyTo })
  }
}

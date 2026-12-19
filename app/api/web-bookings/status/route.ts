import { NextResponse } from 'next/server'
import { requireOrganization } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { getOrgStripe } from '@/lib/org-stripe'

const ALLOWED = ['pending', 'scheduled', 'done', 'cancelled']

export async function POST(req: Request) {
  const { organization } = await requireOrganization()
  const b = await req.json().catch(() => null)
  if (!b?.id || !ALLOWED.includes(b.status)) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })
  const db = createServiceClient()
  if (b.status === 'cancelled') {
    const { data: link } = await db.from('web_bookings').select('payment_ref, paid_amount').eq('id', String(b.id)).eq('organization_id', organization.id).maybeSingle()
    if (link?.payment_ref.startsWith('plink_') && Number(link.paid_amount) === 0) {
      try {
        await (await getOrgStripe(organization.id))?.client.paymentLinks.update(link.payment_ref, { active: false })
      } catch (err) {
        console.error('[web-bookings] no se pudo desactivar el link', err)
        return NextResponse.json({ error: 'No se pudo desactivar el link en Stripe' }, { status: 502 })
      }
    }
  }
  const { data } = await db.from('web_bookings').update({ status: b.status })
    .eq('id', String(b.id)).eq('organization_id', organization.id).select('id').maybeSingle()
  if (!data) return NextResponse.json({ error: 'No encontrada' }, { status: 404 })
  return NextResponse.json({ ok: true })
}

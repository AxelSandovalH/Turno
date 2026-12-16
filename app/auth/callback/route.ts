import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isPlanKey } from '@/lib/plans'
import { isPlatformAdminUser, organizationIdOf } from '@/lib/auth-claims'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')

  if (code) {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error && data.user) {
      if (isPlatformAdminUser(data.user)) {
        return NextResponse.redirect(`${origin}/admin`)
      }
      if (organizationIdOf(data.user)) {
        return NextResponse.redirect(`${origin}/appointments`)
      }
      // Usuario de Google sin negocio todavía: completa los datos en el registro,
      // conservando el plan elegido y, si ya pagó desde un anuncio, su sesión de Stripe
      const plan = searchParams.get('plan')
      const sessionId = searchParams.get('session_id')
      const demo = searchParams.get('demo')
      const next = new URLSearchParams()
      if (isPlanKey(plan)) next.set('plan', plan)
      if (sessionId) next.set('session_id', sessionId)
      // La demo de la landing sigue viva (está en el navegador): se conserva para sembrarla en la cuenta nueva
      if (demo === '1') next.set('demo', '1')
      const qs = next.toString()
      return NextResponse.redirect(`${origin}/register${qs ? `?${qs}` : ''}`)
    }
  }

  return NextResponse.redirect(`${origin}/login?error=oauth`)
}

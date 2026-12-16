import { createClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/service'
import { experiencePreflight, loadExperienceOrg } from '@/lib/experiences'
import { canManage } from '@/lib/experiences-auth'
import { json } from '@/lib/venue/cors'

export const OPTIONS = experiencePreflight

// 8 intentos por IP cada 10 minutos, además del límite propio de Supabase Auth
const hits = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter(t => now - t < 10 * 60_000)
  list.push(now); hits.set(ip, list)
  return list.length > 8
}

/** Inicio de sesión del panel desde el sitio del negocio. Solo entrega sesión a quien administra ese negocio. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const org = await loadExperienceOrg(createServiceClient(), slug)
  if (!org) return json(req, { error: 'Not found' }, { status: 404 })
  const origins = org.origins
  if (limited(req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local')) return json(req, { error: 'Demasiados intentos, espera unos minutos' }, { status: 429, origins })

  const b = await req.json().catch(() => null)
  const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await auth.auth.signInWithPassword({ email: String(b?.email ?? ''), password: String(b?.password ?? '') })
  if (error || !data.session || !canManage(data.user, org.id)) return json(req, { error: 'Correo o contraseña incorrectos' }, { status: 401, origins })
  return json(req, { token: data.session.access_token }, { origins })
}

import { createClient } from '@/lib/supabase/server'
import { isPlatformAdminUser } from '@/lib/auth-claims'

/** ¿Quien hace la petición es administrador de la plataforma? */
export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return isPlatformAdminUser(user)
}

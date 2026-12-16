import { createClient } from '@/lib/supabase/server'
import type { createServiceClient } from '@/lib/supabase/service'
import { organizationIdOf } from '@/lib/auth-claims'

type Account =
  | { ok: true; userId: string; email: string | null }
  | { ok: false; status: number; error: string }

/** Ventana para terminar el alta cuando la cuenta todavía no confirma su correo (y por eso no hay sesión). */
const UNCONFIRMED_WINDOW_MS = 10 * 60_000

/**
 * ¿A qué cuenta se le crea el negocio? Normalmente a la de la sesión; el `userId` del cuerpo se ignora.
 * Sin sesión solo se acepta una cuenta recién creada y sin confirmar (registro con confirmación de correo).
 * En ambos casos, una cuenta que ya tiene negocio no puede cambiarse a otro.
 */
export async function onboardingAccount(db: ReturnType<typeof createServiceClient>, claimedUserId: unknown): Promise<Account> {
  const supabase = await createClient()
  const { data: { user: sessionUser } } = await supabase.auth.getUser()

  let user = sessionUser
  if (!user && typeof claimedUserId === 'string' && claimedUserId) {
    const { data } = await db.auth.admin.getUserById(claimedUserId)
    const fresh = data?.user
    if (fresh && !fresh.email_confirmed_at && Date.now() - Date.parse(fresh.created_at) < UNCONFIRMED_WINDOW_MS) user = fresh
  }

  if (!user) return { ok: false, status: 401, error: 'Inicia sesión para registrar tu negocio.' }
  if (organizationIdOf(user)) return { ok: false, status: 409, error: 'Esta cuenta ya tiene un negocio.' }
  return { ok: true, userId: user.id, email: user.email ?? null }
}

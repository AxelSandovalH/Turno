import type { createServiceClient } from '@/lib/supabase/service'

type DB = ReturnType<typeof createServiceClient>
type AuthUser = { app_metadata?: Record<string, unknown> } | null | undefined

/**
 * Quién puede administrar las experiencias de un negocio desde su sitio. Se usa app_metadata porque solo
 * el servidor puede escribirlo; user_metadata lo puede cambiar el propio usuario.
 */
export const canManage = (user: AuthUser, orgId: string) => user?.app_metadata?.panel_org === orgId

export async function panelUser(db: DB, req: Request, orgId: string): Promise<'ok' | 'anon' | 'forbidden'> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (!token) return 'anon'
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return 'anon'
  return canManage(data.user, orgId) ? 'ok' : 'forbidden'
}

/**
 * Permisos del usuario: SOLO salen de `app_metadata`, que únicamente puede escribir el servidor (service role).
 * `user_metadata` lo edita el propio usuario con `supabase.auth.updateUser`: nunca se usa para autorizar.
 */
type WithAppMetadata = { app_metadata?: Record<string, unknown> | null } | null | undefined

export function organizationIdOf(user: WithAppMetadata): string | undefined {
  const id = user?.app_metadata?.organization_id
  return typeof id === 'string' && id ? id : undefined
}

export function isPlatformAdminUser(user: WithAppMetadata): boolean {
  return user?.app_metadata?.is_platform_admin === true
}

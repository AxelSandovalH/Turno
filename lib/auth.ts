import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import type { Organization } from '@/types/database'
import { organizationIdOf } from '@/lib/auth-claims'

/** Sesión y negocio, leídos UNA vez por petición: el marco del panel y la página comparten el resultado. */
export const getSessionContext = cache(async () => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const organizationId = organizationIdOf(user)
  if (!organizationId) return { user, organization: null }
  const { data: organization } = await createServiceClient().from('organizations').select('*').eq('id', organizationId).single()
  return { user, organization }
})

export async function requireOrganization(): Promise<{ user: { id: string; user_metadata: Record<string, string> }; organization: Organization }> {
  const { user, organization } = await getSessionContext()

  if (!user || !organization) redirect('/login')
  if (organization.subscription_status !== 'active') redirect('/payment')

  return { user: user as { id: string; user_metadata: Record<string, string> }, organization }
}

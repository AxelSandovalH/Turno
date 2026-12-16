/** Las rutas y guardas del servidor ignoran user_metadata al decidir negocio y permisos. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  orgQueries: [] as string[],
  inserts: [] as string[],
  updateUserById: vi.fn(async (_id: string, _attrs: Record<string, unknown>) => ({ error: null })),
  getUserById: vi.fn(async (_id: string) => ({ data: { user: null as null | Record<string, unknown> } })),
}))

vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`) } }))
vi.mock('react', async orig => ({ ...(await orig<typeof import('react')>()), cache: <T,>(f: T) => f }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }) }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    auth: { admin: { updateUserById: h.updateUserById, getUserById: h.getUserById } },
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q, like: () => q, neq: () => q,
        eq: (_c: string, v: string) => { if (table === 'organizations') h.orgQueries.push(v); return q },
        update: () => q,
        insert: () => { h.inserts.push(table); return q },
        single: async () => ({ data: { id: h.orgQueries.at(-1) ?? 'org-nueva', subscription_status: 'active' }, error: null }),
        then: (r: (v: unknown) => unknown) => r({ data: [], error: null }),
      })
      return q
    },
  }),
}))
vi.mock('@/lib/stripe', () => ({ stripe: {} }))
vi.mock('@/lib/resend', () => ({ resend: {}, FROM: '' }))
vi.mock('@/lib/funnel/server', () => ({ recordFunnel: async () => {} }))

import { getSessionContext, requireOrganization } from '@/lib/auth'
import { isPlatformAdmin } from '@/lib/admin-guard'
import { POST as onboarding } from '@/app/api/onboarding/route'

const register = (body: object) => onboarding(new Request('http://localhost/api/onboarding', {
  method: 'POST', body: JSON.stringify({ name: 'Negocio', whatsappNumber: '5216240000000', ...body }),
}))

beforeEach(() => {
  h.user = null; h.orgQueries.length = 0; h.inserts.length = 0
  h.updateUserById.mockClear(); h.getUserById.mockClear()
})

describe('sesión y guardas', () => {
  it('el negocio sale de app_metadata, no de user_metadata', async () => {
    h.user = { id: 'ana', app_metadata: { organization_id: 'org-a' }, user_metadata: { organization_id: 'org-b' } }
    expect((await getSessionContext()).organization?.id).toBe('org-a')
    expect(h.orgQueries).toEqual(['org-a'])
  })

  it('solo con user_metadata no hay negocio', async () => {
    h.user = { id: 'x', app_metadata: {}, user_metadata: { organization_id: 'org-b' } }
    expect((await getSessionContext()).organization).toBeNull()
    await expect(requireOrganization()).rejects.toThrow('redirect:/login')
    expect(h.orgQueries).toEqual([])
  })

  it('nadie se hace administrador desde user_metadata', async () => {
    h.user = { id: 'x', app_metadata: {}, user_metadata: { is_platform_admin: true } }
    expect(await isPlatformAdmin()).toBe(false)
    h.user = { id: 'x', app_metadata: { is_platform_admin: true } }
    expect(await isPlatformAdmin()).toBe(true)
  })
})

describe('alta de negocio', () => {
  it('liga el negocio a la cuenta de la sesión e ignora el userId del cuerpo', async () => {
    h.user = { id: 'yo', email: 'yo@example.com', app_metadata: {} }
    expect((await register({ userId: 'victima' })).status).toBe(200)
    expect(h.updateUserById).toHaveBeenCalledWith('yo', { app_metadata: { organization_id: expect.any(String) } })
  })

  it('sin sesión no se puede tocar una cuenta existente', async () => {
    h.getUserById.mockResolvedValueOnce({ data: { user: { id: 'victima', created_at: new Date().toISOString(), email_confirmed_at: new Date().toISOString() } } })
    expect((await register({ userId: 'victima' })).status).toBe(401)
    expect(h.inserts).toEqual([])
    expect(h.updateUserById).not.toHaveBeenCalled()
  })

  it('permite la cuenta recién creada que aún no confirma su correo', async () => {
    h.getUserById.mockResolvedValueOnce({ data: { user: { id: 'nueva', created_at: new Date().toISOString(), app_metadata: {} } } })
    expect((await register({ userId: 'nueva' })).status).toBe(200)
  })

  it('una cuenta con negocio no puede cambiarse a otro', async () => {
    h.user = { id: 'ana', app_metadata: { organization_id: 'org-a' } }
    expect((await register({})).status).toBe(409)
    expect(h.updateUserById).not.toHaveBeenCalled()
  })
})

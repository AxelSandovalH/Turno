import { describe, expect, it, vi } from 'vitest'

const row = { id: 'o', name: 'n', slug: 's', currency: 'mxn', venue_settings: { allowed_origins: ['https://club.example'] } }
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }) }),
}))

const preflightFrom = async (origin: string) => {
  const { experiencePreflight } = await import('../lib/experiences')
  return experiencePreflight(new Request('http://x', { method: 'OPTIONS', headers: { origin } }), { params: Promise.resolve({ slug: 's' }) })
}

describe('preflight de experiencias', () => {
  it('autoriza el dominio del negocio', async () => {
    const res = await preflightFrom('https://club.example')
    expect(res.headers.get('access-control-allow-origin')).toBe('https://club.example')
    expect(res.headers.get('access-control-allow-headers')).toContain('authorization')
  })
  it('no autoriza otros orígenes', async () => {
    expect((await preflightFrom('https://otro.example')).headers.get('access-control-allow-origin')).toBeNull()
  })
})

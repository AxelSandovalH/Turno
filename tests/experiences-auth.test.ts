import { describe, expect, it } from 'vitest'
import { panelUser } from '../lib/experiences-auth'

const req = (token?: string) => new Request('http://x', { headers: token ? { authorization: `Bearer ${token}` } : {} })
const db = (user: unknown) => ({ auth: { getUser: async () => ({ data: { user }, error: user ? null : new Error('bad') }) } }) as never

describe('acceso al panel', () => {
  it('pide sesión sin token o con token inválido', async () => {
    expect(await panelUser(db(null), req(), 'org')).toBe('anon')
    expect(await panelUser(db(null), req('x'), 'org')).toBe('anon')
  })
  it('ignora user_metadata, que el usuario puede editar', async () => {
    expect(await panelUser(db({ app_metadata: {}, user_metadata: { organization_id: 'org', panel_org: 'org' } }), req('x'), 'org')).toBe('forbidden')
  })
  it('no deja entrar a otro negocio', async () => {
    expect(await panelUser(db({ app_metadata: { panel_org: 'otro' } }), req('x'), 'org')).toBe('forbidden')
    expect(await panelUser(db({ app_metadata: { panel_org: 'org' } }), req('x'), 'org')).toBe('ok')
  })
})

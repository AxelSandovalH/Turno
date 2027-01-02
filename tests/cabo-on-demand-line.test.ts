import { beforeEach, describe, expect, it, vi } from 'vitest'

// Base de datos y WhatsApp de mentira: solo lo que usan las consultas al responsable
type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
const sent: { to: string; body: string }[] = []

function query(table: string) {
  const rows = () => (tables[table] ??= [])
  const filters: ((r: Row) => boolean)[] = []
  let patch: Row | null = null
  let desc: string | null = null
  const run = () => {
    const hit = rows().filter(r => filters.every(f => f(r)))
    if (patch) for (const r of hit) Object.assign(r, patch)
    return desc ? [...hit].sort((a, b) => String(b[desc!]).localeCompare(String(a[desc!]))) : hit
  }
  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return q },
    in: (k: string, v: unknown[]) => { filters.push(r => v.includes(r[k])); return q },
    gte: (k: string, v: string) => { filters.push(r => String(r[k]) >= v); return q },
    order: (k: string, o?: { ascending?: boolean }) => { if (o?.ascending === false) desc = k; return q },
    update: (p: Row) => { patch = p; return q },
    insert: (r: Row) => { rows().push({ id: `id${rows().length + 1}`, status: 'pending', created_at: new Date().toISOString(), ...r }); return Promise.resolve({ error: null }) },
    maybeSingle: () => Promise.resolve({ data: run()[0] ?? null }),
    then: (ok: (v: { data: Row[] }) => unknown) => Promise.resolve({ data: run() }).then(ok),
  }
  return q
}
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({ from: (t: string) => query(t) }) }))
vi.mock('@/lib/ultramsg', () => ({
  sendMessage: async (to: string, body: string) => { sent.push({ to, body }) },
  sendImage: async () => {},
}))

import { consultLine, createOwnerConsult, getOpenConsultByCode, handleOwnerAnswer, isOnDemandPhone } from '@/lib/owner-consults'

const OWNER = '526240000001', LINE = '523120000002', CLIENT = '526240000009'
const org = { id: 'org1', name: 'CMC Pharmacy', whatsapp_number: OWNER, creds: { instance: 'i', token: 't' } }
const to = (n: string) => sent.filter(m => m.to.replace(/\D/g, '').endsWith(n.slice(-10)))
const relay = vi.fn(async () => 'sent' as const)

beforeEach(() => { tables.owner_consults = []; sent.length = 0; relay.mockClear(); process.env.CABO_ON_DEMAND_WHATSAPP = `+${LINE}` })

describe('Cabo On Demand con su propio responsable', () => {
  it('sin responsable configurado todo sigue con el del negocio', async () => {
    process.env.CABO_ON_DEMAND_WHATSAPP = ''
    expect(consultLine({ reason: 'cabo_on_demand', customer_phone: CLIENT })).toBe('owner')
    expect(isOnDemandPhone(LINE)).toBe(false)
    await createOwnerConsult(org, { customerPhone: CLIENT, reason: 'cabo_on_demand', question: 'Pedido Cabo On Demand: 2 hielos' })
    expect(to(OWNER)).toHaveLength(1)
    expect(to(LINE)).toHaveLength(0)
  })

  it('el pedido de la tienda y la cena de restaurante le llegan al de Cabo On Demand; la farmacia, al del negocio', async () => {
    await createOwnerConsult(org, { customerPhone: CLIENT, customerName: 'Dana', reason: 'cabo_on_demand', question: 'Pedido Cabo On Demand: 1 tequila' })
    await createOwnerConsult(org, { customerPhone: '526240000010', reason: 'restaurante', question: 'Cena de Nick-San para 4' })
    await createOwnerConsult(org, { customerPhone: CLIENT, reason: 'receta', question: 'Pide amoxicilina' })
    expect(to(LINE)).toHaveLength(2)
    expect(to(LINE)[0].body).toContain('Cabo On Demand · pedido de la tienda')
    expect(to(LINE)[0].body).toMatch(/link \d{4} 160 usd concepto/)
    expect(to(OWNER)).toHaveLength(1)
    expect(to(OWNER)[0].body).toContain('amoxicilina')
    // el mismo cliente tiene dos consultas abiertas, una por línea, con códigos distintos
    const mine = tables.owner_consults.filter(c => c.customer_phone === CLIENT)
    expect(mine).toHaveLength(2)
    expect(new Set(mine.map(c => c.code)).size).toBe(2)
  })

  it('cada responsable contesta solo lo suyo', async () => {
    await createOwnerConsult(org, { customerPhone: CLIENT, reason: 'cabo_on_demand', question: 'Pedido Cabo On Demand: 1 tequila' })
    await createOwnerConsult(org, { customerPhone: CLIENT, reason: 'receta', question: 'Pide amoxicilina' })
    // El del negocio contesta: se responde la de farmacia, no el pedido
    expect(await handleOwnerAnswer(org, 'Sí hay, 250 pesos', relay)).toBe(true)
    expect(tables.owner_consults.find(c => c.reason === 'receta')?.status).toBe('answered')
    expect(tables.owner_consults.find(c => c.reason === 'cabo_on_demand')?.status).toBe('pending')
    // Ya no le queda nada: otro mensaje suyo no toca el pedido de Cabo On Demand
    expect(await handleOwnerAnswer(org, 'otra cosa', relay)).toBe(false)
    // El de Cabo On Demand contesta el suyo desde su número
    expect(await handleOwnerAnswer({ ...org, whatsapp_number: LINE }, 'Sí hay todo', relay, 'ondemand')).toBe(true)
    expect(tables.owner_consults.find(c => c.reason === 'cabo_on_demand')?.status).toBe('answered')
    expect(relay).toHaveBeenCalledTimes(2)
    expect(to(LINE).at(-1)?.body).toContain('Listo, se lo comuniqué')
  })

  it('el código de un pedido sirve para cobrarlo aunque ya se haya contestado, y solo a su responsable', async () => {
    await createOwnerConsult(org, { customerPhone: CLIENT, customerName: 'Dana', reason: 'cabo_on_demand', question: 'Pedido Cabo On Demand: 1 tequila' })
    const code = String(tables.owner_consults[0].code)
    expect(await getOpenConsultByCode('org1', code, 'owner')).toBeNull()
    await handleOwnerAnswer({ ...org, whatsapp_number: LINE }, 'Sí hay todo', relay, 'ondemand')
    expect(await getOpenConsultByCode('org1', code, 'ondemand')).toMatchObject({ customer_phone: CLIENT, customer_name: 'Dana' })
    expect(await getOpenConsultByCode('org1', code)).toBeNull() // contestada: para el flujo de siempre ya no está abierta
  })

  it('si el de Cabo On Demand pide como cliente, lo atiende el del negocio', async () => {
    expect(consultLine({ reason: 'cabo_on_demand', customer_phone: LINE })).toBe('owner')
    await createOwnerConsult(org, { customerPhone: LINE, reason: 'cabo_on_demand', question: 'Pedido Cabo On Demand: 3 snacks' })
    expect(to(OWNER)).toHaveLength(1)
    expect(to(LINE)).toHaveLength(0)
  })
})

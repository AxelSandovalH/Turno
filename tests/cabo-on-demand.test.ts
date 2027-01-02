import { afterEach, describe, expect, it, vi } from 'vitest'
import { ON_DEMAND, orderSummary, quoteOnDemand, searchOnDemand } from '@/lib/cabo-on-demand'
import { buildPharmacyPrompt } from '@/lib/agent/pharmacy-prompt'
import { onDemandTools, handoffTools } from '@/lib/agent/tools'

const CATALOG = [
  { id: 1, slug: 'moet-imperial', name: 'Moët & Chandon Imperial Brut 750 ml', price: 15400, department: 'liquor', purchasable: true },
  { id: 2, slug: 'brie-president', name: 'Brie Cheese President 555 g', price: 1540, department: 'groceries', purchasable: true },
  { id: 3, slug: 'ice-bag', name: 'Baja Cold Purified Ice Bag 3 kg', price: 189, department: 'home', purchasable: true },
  { id: 4, slug: 'agotado', name: 'Sold Out Thing', price: 500, department: 'groceries', purchasable: false },
]
function fakeStore(ok = true) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (!ok) return new Response('down', { status: 503 })
    const url = new URL(String(input))
    const ids = url.searchParams.get('ids')
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const items = ids ? ids.split(',').map(Number).map(id => CATALOG.find(i => i.id === id && i.purchasable)).filter(Boolean) : CATALOG.filter(i => i.name.toLowerCase().includes(q))
    return Response.json({ total: items.length, items })
  })
}
afterEach(() => vi.restoreAllMocks())

describe('Cabo On Demand: tienda', () => {
  it('busca productos con precio en dólares y no ofrece lo que no se puede pedir', async () => {
    fakeStore()
    expect(await searchOnDemand('brie')).toEqual([{ id: 2, name: 'Brie Cheese President 555 g', price_usd: 15.4, department: 'groceries', alcohol: false, url: `${ON_DEMAND.site}/product/brie-president` }])
    expect(await searchOnDemand('sold out')).toEqual([])
    expect((await searchOnDemand('chandon'))?.[0]).toMatchObject({ alcohol: true, price_usd: 154 })
  })

  it('si la tienda no responde devuelve null, no una lista vacía', async () => {
    fakeStore(false)
    expect(await searchOnDemand('ice')).toBeNull()
    expect(await quoteOnDemand([{ id: 1, quantity: 1 }])).toEqual({ ok: false, reason: 'catalogo_no_disponible' })
  })

  it('calcula el total con los precios de la tienda y la entrega', async () => {
    fakeStore()
    const q = await quoteOnDemand([{ id: 1, quantity: 1 }, { id: 2, quantity: 2 }, { id: 2, quantity: 1 }])
    expect(q).toMatchObject({ ok: true, subtotalUsd: 200.2, deliveryUsd: 35, totalUsd: 235.2, hasAlcohol: true })
    if (!q.ok) throw new Error('sin estimado')
    const text = orderSummary(q, { place: 'Villa 12, Pedregal', when: 'hoy 7 pm' })
    for (const part of ['Entrega: Villa 12, Pedregal · hoy 7 pm', '• 3 × Brie Cheese President 555 g $46.20', 'Subtotal $200.20 + entrega $35.00 = $235.20 USD', '18+']) expect(text).toContain(part)
    expect(text.length).toBeLessThanOrEqual(500)
  })

  it('rechaza pedidos bajo el mínimo, productos que ya no están y pedidos vacíos', async () => {
    fakeStore()
    expect(await quoteOnDemand([{ id: 3, quantity: 2 }])).toEqual({ ok: false, reason: 'minimo', subtotalUsd: 3.78, faltanUsd: 71.22 })
    expect(await quoteOnDemand([{ id: 1, quantity: 1 }, { id: 4, quantity: 1 }, { id: 99, quantity: 1 }])).toEqual({ ok: false, reason: 'producto_no_disponible', missing: [4, 99] })
    expect(await quoteOnDemand([{ id: 1, quantity: 0 }, { id: -3, quantity: 2 }])).toEqual({ ok: false, reason: 'sin_productos' })
  })

  it('un pedido muy largo se resume sin pasar del tope del aviso', async () => {
    const lines = Array.from({ length: 15 }, (_, n) => ({ id: n + 1, name: `Producto con un nombre bastante largo número ${n + 1}`, quantity: 2, unitUsd: 10, lineUsd: 20, url: '', alcohol: false }))
    const text = orderSummary({ ok: true, lines, subtotalUsd: 300, deliveryUsd: 35, totalUsd: 335, hasAlcohol: false }, { place: 'Hotel Hard Rock, Cabo San Lucas', notes: 'Tocar en recepción' })
    expect(text.length).toBeLessThanOrEqual(500)
    expect(text).toMatch(/y \d+ productos más/)
    expect(text).toContain('= $335.00 USD')
  })
})

describe('Cabo On Demand: instrucciones y herramientas del asistente', () => {
  it('las instrucciones ofrecen la tienda y los restaurantes, y ya no niegan el súper', () => {
    const prompt = buildPharmacyPrompt({ name: 'CMC Pharmacy', timezone: 'America/Mazatlan', welcome_message: null })
    expect(prompt).not.toMatch(/NO ofrecemos: supermercado/)
    for (const part of ['cabo_on_demand_search', 'cabo_on_demand_order', 'Sunset Monalisa', 'Nick-San Palmilla', 'reason "restaurante"', 'pedido mínimo $75 USD', `${ON_DEMAND.site}/restaurants`]) expect(prompt).toContain(part)
  })

  it('las herramientas existen y el pase al responsable acepta los motivos nuevos', () => {
    expect(onDemandTools.map(t => t.name)).toEqual(['cabo_on_demand_search', 'cabo_on_demand_order'])
    const reasons = (handoffTools[0].input_schema.properties as { reason: { enum: string[] } }).reason.enum
    expect(reasons).toEqual(expect.arrayContaining(['restaurante', 'cabo_on_demand']))
  })
})

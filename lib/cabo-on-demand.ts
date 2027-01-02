// Tienda de Cabo On Demand (caboondemand.com) para el asistente de WhatsApp: busca productos en el buscador
// público de la tienda y arma el estimado de un pedido. Aquí no se cobra ni se aparta nada: el responsable
// confirma existencia y manda el link de pago.

const BASE = (process.env.CABO_ON_DEMAND_BASE ?? 'https://www.caboondemand.com').replace(/\/+$/, '')
const TIMEOUT_MS = 6000

/** Reglas de la tienda (src/config/store.ts del sitio). Si cambian allá, cambian aquí. */
export const ON_DEMAND = {
  site: BASE,
  minimumUsd: 75,
  deliveryFeeUsd: 35,
  deliveryTime: '60 a 90 minutos',
  alcoholHours: '8:00 a 22:00',
  alcoholMinAge: 18,
  zones: ['Cabo San Lucas', 'San José del Cabo', 'Corredor Turístico', 'Rolling Hills', 'Todos Santos'],
  departments: 'súper y despensa, vinos y licores, cuidado personal, flores, pasteles y celebraciones, y artículos para la villa',
  restaurantsPage: `${BASE}/restaurants`,
  /** Cena de restaurante a domicilio: sin menú ni precios; el equipo confirma el total antes de pedir. */
  restaurants: {
    'Cabo San Lucas': ['Sunset Monalisa', 'Taboo Cabo', 'Rosa Negra', 'Nick-San Cabo', "Lorenzillo's", "Edith's"],
    'San José del Cabo': ['Carbón Cabrón', 'Osteria 107', 'Don Sanchez', 'La Lupita Taco & Mezcal', 'Acre', "Flora's Field Kitchen", 'Nick-San Palmilla'],
  },
} as const

export interface OnDemandItem { id: number; slug: string; name: string; price: number; department: string; purchasable: boolean }
export interface OnDemandLine { id: number; name: string; quantity: number; unitUsd: number; lineUsd: number; url: string; alcohol: boolean }
export type OnDemandQuote =
  | { ok: true; lines: OnDemandLine[]; subtotalUsd: number; deliveryUsd: number; totalUsd: number; hasAlcohol: boolean }
  | { ok: false; reason: 'sin_productos' | 'producto_no_disponible' | 'minimo' | 'catalogo_no_disponible'; missing?: number[]; subtotalUsd?: number; faltanUsd?: number }

const usd = (cents: number) => Math.round(cents) / 100
export const productUrl = (i: { slug: string }) => `${BASE}/product/${i.slug}`
const isAlcohol = (department: string) => /wine|spirit|liquor|beer|alcohol/i.test(department)

async function api(params: URLSearchParams): Promise<OnDemandItem[] | null> {
  try {
    const res = await fetch(`${BASE}/api/search?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } })
    if (!res.ok) return null
    const json = await res.json() as { items?: unknown }
    if (!Array.isArray(json.items)) return null
    return json.items.filter((i): i is OnDemandItem =>
      !!i && typeof i === 'object' && Number.isInteger((i as OnDemandItem).id) && typeof (i as OnDemandItem).name === 'string' && Number.isFinite((i as OnDemandItem).price) && typeof (i as OnDemandItem).slug === 'string')
  } catch {
    return null
  }
}

/** Busca productos por nombre (los nombres del catálogo están en inglés). null = la tienda no respondió. */
export async function searchOnDemand(query: string, limit = 5) {
  const q = String(query ?? '').trim().slice(0, 80)
  if (q.length < 2) return []
  const items = await api(new URLSearchParams({ q }))
  if (!items) return null
  return items.filter(i => i.purchasable !== false).slice(0, limit).map(i => ({
    id: i.id, name: i.name, price_usd: usd(i.price), department: i.department, alcohol: isAlcohol(i.department ?? ''), url: productUrl(i),
  }))
}

/** Estimado de un pedido con los precios de la tienda en este momento: subtotal, entrega y total. */
export async function quoteOnDemand(input: { id: number; quantity: number }[]): Promise<OnDemandQuote> {
  const wanted = new Map<number, number>()
  for (const l of Array.isArray(input) ? input.slice(0, 15) : []) {
    const id = Math.trunc(Number(l?.id)); const qty = Math.trunc(Number(l?.quantity))
    if (id > 0 && qty > 0 && qty <= 50) wanted.set(id, (wanted.get(id) ?? 0) + qty)
  }
  if (!wanted.size) return { ok: false, reason: 'sin_productos' }
  const found = await api(new URLSearchParams({ ids: [...wanted.keys()].join(',') }))
  if (!found) return { ok: false, reason: 'catalogo_no_disponible' }
  const byId = new Map(found.map(i => [i.id, i]))
  const missing = [...wanted.keys()].filter(id => !byId.has(id))
  if (missing.length) return { ok: false, reason: 'producto_no_disponible', missing }

  const lines: OnDemandLine[] = [...wanted].map(([id, quantity]) => {
    const i = byId.get(id)!
    return { id, name: i.name, quantity, unitUsd: usd(i.price), lineUsd: usd(i.price * quantity), url: productUrl(i), alcohol: isAlcohol(i.department ?? '') }
  })
  const subtotalUsd = Math.round(lines.reduce((s, l) => s + l.lineUsd * 100, 0)) / 100
  if (subtotalUsd < ON_DEMAND.minimumUsd) return { ok: false, reason: 'minimo', subtotalUsd, faltanUsd: Math.round((ON_DEMAND.minimumUsd - subtotalUsd) * 100) / 100 }
  return { ok: true, lines, subtotalUsd, deliveryUsd: ON_DEMAND.deliveryFeeUsd, totalUsd: Math.round((subtotalUsd + ON_DEMAND.deliveryFeeUsd) * 100) / 100, hasAlcohol: lines.some(l => l.alcohol) }
}

const money = (n: number) => `$${n.toFixed(2)}`

/** Texto del pedido para el responsable (cabe en el aviso: máximo 500 caracteres). */
export function orderSummary(q: Extract<OnDemandQuote, { ok: true }>, o: { place: string; when?: string; notes?: string }): string {
  const head = `Pedido Cabo On Demand\nEntrega: ${o.place}${o.when ? ` · ${o.when}` : ''}`
  const foot = `Subtotal ${money(q.subtotalUsd)} + entrega ${money(q.deliveryUsd)} = ${money(q.totalUsd)} USD${q.hasAlcohol ? '\nLleva alcohol: 18+ con identificación.' : ''}${o.notes ? `\nNota: ${o.notes}` : ''}`
  const room = 500 - head.length - foot.length - 2
  let body = ''
  for (const [n, l] of q.lines.entries()) {
    const line = `• ${l.quantity} × ${l.name} ${money(l.lineUsd)}\n`
    const rest = q.lines.length - n
    if (body.length + line.length > room - 24) { body += `• y ${rest} producto${rest === 1 ? '' : 's'} más\n`; break }
    body += line
  }
  return `${head}\n${body}${foot}`.slice(0, 500)
}

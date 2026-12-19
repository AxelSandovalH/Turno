/**
 * Redes de sitios: un negocio que cobra desde varios sitios web propios. Cada cobro llega a `web_bookings`
 * con un `source`; aquí se dice a qué sitio corresponde cada valor.
 */
export interface NetworkSite {
  key: string
  name: string
  domain: string
  /** Color del sitio en el calendario general */
  color: string
  /** Otros valores de `source` que también son de este sitio (el dominio y la clave ya cuentan) */
  aliases?: string[]
}

export interface Network { name: string; sites: NetworkSite[] }

const CMC: Network = {
  name: 'Red CMC',
  sites: [
    { key: 'cmc-pharmacy-cabo', name: 'CMC Pharmacy Cabo', domain: 'cmcpharmacycabo.com', color: '#10b981' },
    { key: 'cabo-walk-in-clinic', name: 'Cabo Walk-In Clinic', domain: 'cabowalkinclinic.com', color: '#ef4444' },
    { key: 'cvu-pharmacy', name: 'CVU Pharmacy', domain: 'cvupharmacy.com', color: '#3b82f6' },
    { key: 'pharmacydoctors', name: 'PharmacyDoctors', domain: 'pharmacydoctors.com', color: '#a855f7' },
    { key: 'cabo-surprise', name: 'Cabo Surprise', domain: 'cabosurprise.com', color: '#d946ef' },
    { key: 'cabo-on-demand', name: 'Cabo On Demand', domain: 'caboondemand.com', color: '#ec4899' },
    { key: 'rmc-pharmacy', name: 'RMC Pharmacy', domain: 'rmcpharmacy.com', color: '#6366f1' },
  ],
}

// Por slug del negocio en Turno
const NETWORKS: Record<string, Network> = { 'cabo-concierge': CMC, 'cabo-pharmacy': CMC }

export const networkFor = (slug: string | null | undefined): Network | null => (slug ? NETWORKS[slug] ?? null : null)

export const siteLogo = (key: string) => `/network/cmc/${key}.png`

const norm = (v: string) => v.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\.com.*$/, '').replace(/[^a-z0-9]/g, '')

/** A qué sitio de la red corresponde un `source`; null si no se reconoce. */
export function siteForSource(network: Network, source: string | null | undefined): NetworkSite | null {
  const s = norm(source ?? '')
  if (!s) return null
  return network.sites.find(x => [x.key, x.domain, ...(x.aliases ?? [])].some(a => norm(a) === s)) ?? null
}

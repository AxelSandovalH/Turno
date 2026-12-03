import { Wine } from 'lucide-react'
import type { BusinessProfile } from './types'

export const venue: BusinessProfile = {
  type: 'venue',
  displayName: 'Restaurante con reservas, beach club o club',
  emoji: '🌙',
  staffLabel: { singular: 'Host', plural: 'Equipo' },
  customerLabel: { singular: 'Invitado', plural: 'Invitados' },
  staffIcon: Wine,
  // Sin agenda de citas: el flujo central es la noche (reservas con mesa, plano y cartelera), con su sitio propio consumiendo la API pública
  capabilities: new Set(['tables', 'reservations', 'nightlife', 'whatsapp-bot']),
  modules: [
    { id: 'reservas',      href: '/reservas',      title: 'Reservas' },
    { id: 'mesas',         href: '/mesas',         title: 'Mesas' },
    { id: 'cartelera',     href: '/cartelera',     title: 'Cartelera' },
    { id: 'menu',          href: '/menu',          title: 'Menú' },
    { id: 'conversations', href: '/conversations', title: 'Conversaciones' },
    { id: 'whatsapp',      href: '/whatsapp',      title: 'WhatsApp' },
    { id: 'settings',      href: '/settings',      title: 'Configuración' },
  ],
}

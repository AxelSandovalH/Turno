import type { LucideIcon } from 'lucide-react'

export type BusinessType =
  | 'barbershop'
  | 'spa'
  | 'psychology'
  | 'dentistry'
  | 'physiotherapy'
  | 'laboratory'
  | 'charter'
  | 'tattoo'
  | 'consulting'
  | 'tours'
  | 'restaurant'
  | 'pharmacy'
  | 'events'
  | 'cleaning'
  | 'venue'
  | 'other'

/**
 * Capacidades que un perfil puede habilitar. Las features preguntan por
 * capacidad (hasCapability), nunca por business_type directamente — así un
 * perfil futuro puede combinar capacidades sin tocar el código de cada feature.
 */
export type Capability =
  /** Motor de citas: agenda, slots, horarios, recordatorios, confirmaciones */
  | 'appointments'
  /** Bot de WhatsApp que agenda (requiere appointments) */
  | 'whatsapp-bot'
  /** Página pública de reservas /book/[slug] */
  | 'booking-page'
  /** Expediente clínico: SOAP, NOM-004, planes de tratamiento, portal paciente */
  | 'clinical-records'
  /** Comisiones por profesional en Finanzas */
  | 'commissions'
  /** Anticipo por Stripe al agendar */
  | 'deposits'
  /** Módulo de laboratorio: catálogo de estudios, órdenes, captura de resultados */
  | 'lab-orders'
  /** Precios de catálogo variables: se muestran como "desde $X" y el total se confirma en el negocio */
  | 'variable-pricing'
  /** Foto por servicio: se sube en Servicios y se muestra en la página pública de reservas */
  | 'service-photos'
  /** Pedidos y delivery: menú, carrito público, tablero de pedidos y bot que toma pedidos */
  | 'orders'
  /** Propiedades por cliente y hora límite de entrega en cada reserva (limpieza de rentas) */
  | 'properties'
  /** Eventos con inscripción pública y pago en línea (carreras): lista de inscritos */
  | 'events'
  /** Zonas y mesas con plano del lugar (restaurantes con reservas, beach clubs, clubs) */
  | 'tables'
  /** Reservas por noche con asignación de mesa, lista de espera y check-in; API pública para el sitio del negocio */
  | 'reservations'
  /** Cartelera de noches (eventos con line-up) publicada en el sitio del negocio */
  | 'nightlife'

/** Entrada del sidebar. El orden del array define el orden en pantalla. */
export interface ProfileModule {
  id: string
  href: string
  /** Título fijo, o null para módulos cuyo label depende del perfil (staff/patients) */
  title: string | null
}

export interface BusinessProfile {
  type: BusinessType
  /** Nombre del giro para selectores de registro/onboarding */
  displayName: string
  emoji: string
  staffLabel: { singular: string; plural: string }
  /** Cómo se llama al cliente en este giro; sin definir = Paciente/Cliente según el expediente */
  customerLabel?: { singular: string; plural: string }
  staffIcon: LucideIcon
  capabilities: ReadonlySet<Capability>
  /** Módulos visibles en el sidebar, en orden */
  modules: readonly ProfileModule[]
}

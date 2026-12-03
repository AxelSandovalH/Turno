import { requireOrganization } from '@/lib/auth'
import { hasCapability } from '@/lib/profiles/registry'
import { parseVenueSettings } from '@/lib/venue/settings'
import { SettingsForm } from './settings-form'
import { VenueSettingsForm } from './venue-settings'

// Fuera del componente: Date.now() no puede llamarse durante el render
const isFuture = (iso: string | null) => !!iso && new Date(iso).getTime() > Date.now()

export default async function SettingsPage() {
  const { organization } = await requireOrganization()
  const isVenue = hasCapability(organization.business_type, 'reservations')
  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configuración</h1>
        <p className="text-muted-foreground text-sm">{organization.whatsapp_bot_enabled ? 'Ajusta los datos de tu negocio y el bot de WhatsApp' : 'Ajusta los datos de tu negocio'}</p>
      </div>
      {isVenue && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Tu lugar y sus reservas</h2>
          <VenueSettingsForm initial={parseVenueSettings((organization as typeof organization & { venue_settings?: unknown }).venue_settings)} slug={organization.slug} />
        </div>
      )}
      <SettingsForm organization={organization} inTrial={isFuture(organization.trial_ends_at)} />
    </div>
  )
}

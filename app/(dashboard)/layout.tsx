import { AppSidebar } from '@/components/dashboard/app-sidebar'
import { SubscriptionGate } from '@/components/dashboard/subscription-gate'
import { SetupNudge } from '@/components/dashboard/setup-nudge'
import { getSetupProgress } from '@/lib/setup/progress'
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { ThemeSwitch } from '@/components/ui/theme-switch'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  let organization = null
  if (user?.user_metadata?.organization_id) {
    const service = createServiceClient()
    const { data } = await service
      .from('organizations')
      .select('*')
      .eq('id', user.user_metadata.organization_id)
      .single()
    organization = data
  }

  const status = organization?.subscription_status ?? 'trialing'
  // Mientras le falte configurar algo, el panel le recuerda (de forma llamativa) que la IA lo ayuda a terminar
  const setup = organization ? await getSetupProgress(createServiceClient(), organization.id).catch(() => null) : null
  const nextStep = setup?.steps.find(s => !s.done)

  return (
    <SubscriptionGate status={status} prepaid={organization?.payment_mode === 'prepaid'}>
      <SidebarProvider>
        <div className="print:hidden contents">{organization && <AppSidebar organization={organization} />}</div>
        <main className="flex-1 min-w-0 bg-background">
          <div className="print:hidden flex items-center justify-between px-4 py-3 border-b border-border">
            <SidebarTrigger className="text-muted-foreground/40 hover:text-muted-foreground" />
            <div style={{ transform: 'scale(0.65)', transformOrigin: 'right center' }}>
              <ThemeSwitch />
            </div>
          </div>
          {/* Ancho por defecto 1024px; una página que necesite más lo pide con
              data-wide en su raíz (ej. Citas) y sube a 1600px */}
          <div className="p-4 sm:p-6 max-w-5xl has-[[data-wide]]:max-w-[1600px]">
            {setup && nextStep && status === 'active' && !['events', 'cleaning', 'venue'].includes(organization?.business_type ?? '') && <SetupNudge done={setup.done} total={setup.total} next={nextStep.label} />}
            {children}
          </div>
        </main>
      </SidebarProvider>
    </SubscriptionGate>
  )
}

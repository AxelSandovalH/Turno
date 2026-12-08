'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  CalendarDays, Clock, Settings, Tag, FlaskConical, ClipboardList, Microscope, FileText,
  LogOut, FolderHeart, Search, ChevronRight, BarChart2, MessageCircle, DollarSign, ShoppingBag, UtensilsCrossed, QrCode, Sparkles, CalendarRange, Home, Bot, Armchair, Music,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
} from '@/components/ui/sidebar'
import { TurnoLogo } from '@/components/ui/turno-logo'
import { staffLabel as getStaffLabel, customerLabel as getCustomerLabel, staffIcon } from '@/lib/business-type'
import { getProfile } from '@/lib/profiles/registry'
import { networkFor, siteLogo } from '@/lib/network'
import type { Organization } from '@/types/database'

// ── Types ──────────────────────────────────────────────────────────────────────

type ResultType = 'module' | 'staff' | 'service' | 'patient'

interface SearchResult {
  id: string
  title: string
  subtitle?: string
  breadcrumb: string[]   // e.g. ['Equipo', 'Carlos Reyes']
  href: string
  type: ResultType
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function useDebounce<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

// ── Component ──────────────────────────────────────────────────────────────────

const MODULE_SUBTITLES: Record<string, string> = {
  setup:         'Arma tu negocio con ayuda de la IA',
  appointments:  'Agenda del día',
  orders:        'Pedidos en curso',
  menu:          'Platillos, fotos y extras',
  patients:      'Expedientes y perfiles',
  staff:         'Tu equipo de trabajo',
  services:      'Catálogo y precios',
  schedule:      'Disponibilidad y bloqueos',
  conversations: 'Historial de WhatsApp',
  whatsapp:      'Conecta tu número con QR',
  finanzas:      'Ingresos, comisiones, cortes',
  analytics:     'Citas, ingresos, tendencias',
  settings:      'Negocio, WhatsApp, cuenta',
  week:          'Agenda semanal de cada persona',
  properties:    'Propiedades de cada anfitrión',
  bot:           'Chatea con tu asistente sin WhatsApp',
  'lab-orders':  'Recepción y órdenes de laboratorio',
  'lab-tests':   'Catálogo de estudios y analitos',
  'lab-worklist': 'Órdenes pendientes de captura',
  'lab-quotes':  'Presupuestos imprimibles sin venta',
  reservas:      'La noche: llegadas, mesas y check-in',
  mesas:         'Zonas, mesas y plano',
  cartelera:     'Noches, line-up y DJs',
}

export function AppSidebar({ organization }: { organization: Organization }) {
  const profile = getProfile(organization.business_type)
  const staffLabel   = getStaffLabel(organization.business_type, true)
  const patientLabel = getCustomerLabel(organization.business_type, true)

  // Los módulos del sidebar los define el perfil del negocio; title: null se
  // resuelve aquí con el label del perfil (Pacientes/Clientes, Barberos/etc.)
  const modules: SearchResult[] = profile.modules
    // El módulo de conversaciones solo existe si la org tiene el bot activo
    .filter(m => (m.id !== 'conversations' && m.id !== 'whatsapp') || organization.whatsapp_bot_enabled)
    .map(m => {
    const title = m.title ?? (m.id === 'patients' ? patientLabel : m.id === 'staff' ? 'Equipo' : staffLabel)
    return {
      id: m.id,
      type: 'module' as ResultType,
      title,
      subtitle: MODULE_SUBTITLES[m.id],
      breadcrumb: [title],
      href: m.href,
    }
  })

  const pathname = usePathname()
  // Negocios con varios sitios (CMC): calendario de toda la red y un módulo por sitio, arriba del menú
  const network = networkFor(organization.slug)
  const router   = useRouter()
  const supabase = createClient()

  const [query, setQuery]       = useState('')
  const [focused, setFocused]   = useState(false)
  const [results, setResults]   = useState<SearchResult[]>([])
  const [loading, setLoading]   = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const dropRef  = useRef<HTMLDivElement>(null)
  const debouncedQuery = useDebounce(query, 220)

  // ── Live search ─────────────────────────────────────────────────────────────
  const search = useCallback(async (q: string) => {
    const trimmed = q.trim()
    if (!trimmed) { setResults([]); return }

    setLoading(true)
    const orgId = organization.id
    const like  = `%${trimmed}%`

    const [staffRes, servicesRes, patientsRes] = await Promise.all([
      supabase
        .from('staff')
        .select('id, name, role, is_owner')
        .eq('organization_id', orgId)
        .eq('is_active', true)
        .ilike('name', like)
        .limit(5),
      supabase
        .from('services')
        .select('id, name, price, duration_minutes')
        .eq('organization_id', orgId)
        .eq('is_active', true)
        .ilike('name', like)
        .limit(5),
      supabase
        .from('customers')
        .select('id, name, phone')
        .eq('organization_id', orgId)
        .or(`name.ilike.${like},phone.ilike.${like}`)
        .limit(5),
    ])

    const moduleMatches: SearchResult[] = modules.filter(m =>
      m.title.toLowerCase().includes(trimmed.toLowerCase()) ||
      (m.subtitle ?? '').toLowerCase().includes(trimmed.toLowerCase())
    )

    const staffResults: SearchResult[] = (staffRes.data ?? []).map(s => ({
      id:         `staff-${s.id}`,
      type:       'staff' as ResultType,
      title:      s.name,
      subtitle:   s.is_owner ? 'Dueño' : s.role,
      breadcrumb: ['Equipo', s.name],
      href:       '/staff',
    }))

    const serviceResults: SearchResult[] = (servicesRes.data ?? []).map(s => ({
      id:         `service-${s.id}`,
      type:       'service' as ResultType,
      title:      s.name,
      subtitle:   [s.duration_minutes ? `${s.duration_minutes} min` : null, s.price ? `$${s.price}` : null].filter(Boolean).join(' · ') || undefined,
      breadcrumb: ['Servicios', s.name],
      href:       '/services',
    }))

    const patientResults: SearchResult[] = (patientsRes.data ?? []).map(p => ({
      id:         `patient-${p.id}`,
      type:       'patient' as ResultType,
      title:      p.name ?? p.phone,
      subtitle:   p.name ? p.phone : undefined,
      breadcrumb: [patientLabel, p.name ?? p.phone],
      href:       `/patients/${p.id}`,
    }))

    setResults([...moduleMatches, ...staffResults, ...serviceResults, ...patientResults])
    setLoading(false)
  }, [organization.id, organization.business_type]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { search(debouncedQuery) }, [debouncedQuery, search])

  // ── Keyboard shortcut ────────────────────────────────────────────────────────
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); inputRef.current?.focus() }
      if (e.key === 'Escape') { inputRef.current?.blur(); setQuery('') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Click outside to close ───────────────────────────────────────────────────
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropRef.current && !dropRef.current.contains(e.target as Node) &&
          !inputRef.current?.contains(e.target as Node)) {
        setFocused(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  async function handleLogout() {
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  const showDrop  = focused && query.trim().length > 0
  const navItems  = query.trim() ? [] : modules // hide nav when searching

  // Group for display
  const grouped: { label: string; items: SearchResult[] }[] = []
  const moduleMatches = results.filter(r => r.type === 'module')
  const dataMatches   = results.filter(r => r.type !== 'module')

  if (moduleMatches.length) grouped.push({ label: 'Módulos', items: moduleMatches })
  if (dataMatches.length) {
    const byType: Record<string, SearchResult[]> = {}
    for (const r of dataMatches) {
      if (!byType[r.type]) byType[r.type] = []
      byType[r.type].push(r)
    }
    const typeLabel: Record<string, string> = { staff: 'Equipo', service: 'Servicios', patient: patientLabel }
    for (const [type, items] of Object.entries(byType)) {
      grouped.push({ label: typeLabel[type] ?? type, items })
    }
  }

  return (
    <Sidebar>
      {/* Header */}
      <SidebarHeader className="px-4 py-4 border-b border-[var(--sidebar-border)] space-y-3">
        {organization.logo_url ? (
          // Con logo propio: bloque grande arriba (alto fijo, ancho según la proporción
          // del logo) y debajo el nombre y el número
          <div className="flex flex-col gap-2.5">
            <div className="h-24 self-start max-w-full rounded-xl overflow-hidden bg-white flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={organization.logo_url}
                alt={organization.name}
                className="h-full w-auto max-w-[224px] object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--sidebar-foreground)] truncate leading-tight">
                {organization.name}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div style={{ flexShrink: 0, color: 'var(--sidebar-foreground)' }}>
              <TurnoLogo height={28} />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--sidebar-foreground)] truncate leading-tight">
                {organization.name}
              </p>
            </div>
          </div>
        )}

        {/* Search */}
        <div className="relative">
          <div className={`flex items-center gap-2 rounded-lg border px-2.5 h-8 transition-colors ${focused ? 'border-[var(--primary)] bg-[var(--sidebar-accent)]' : 'border-[var(--sidebar-border)] bg-[var(--sidebar-accent)]'}`}>
            <Search className="h-3.5 w-3.5 text-[var(--muted-foreground)] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Buscar..."
              value={query}
              onChange={e => setQuery(e.target.value)}
              onFocus={() => setFocused(true)}
              className="flex-1 bg-transparent text-[12px] text-[var(--sidebar-foreground)] placeholder:text-[var(--muted-foreground)] outline-none min-w-0"
            />
            {query ? (
              <button onClick={() => { setQuery(''); setResults([]) }} className="text-[var(--muted-foreground)] hover:text-[var(--sidebar-foreground)] text-xs">✕</button>
            ) : (
              <span className="text-[10px] text-[var(--muted-foreground)] shrink-0 hidden sm:block">⌘K</span>
            )}
          </div>

          {/* Dropdown results */}
          {showDrop && (
            <div
              ref={dropRef}
              className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-[var(--sidebar-border)] bg-[var(--sidebar)] shadow-xl overflow-hidden"
              style={{ maxHeight: '65vh', overflowY: 'auto' }}
            >
              {loading && (
                <p className="text-[11px] text-[var(--muted-foreground)] px-3 py-3">Buscando...</p>
              )}

              {!loading && results.length === 0 && (
                <p className="text-[11px] text-[var(--muted-foreground)] px-3 py-3">Sin resultados para "{query}"</p>
              )}

              {!loading && grouped.map(group => (
                <div key={group.label}>
                  <p className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase tracking-widest px-3 pt-3 pb-1">
                    {group.label}
                  </p>
                  {group.items.map(item => (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => { setQuery(''); setResults([]); setFocused(false) }}
                      className="flex items-start gap-2.5 px-3 py-2 hover:bg-[var(--sidebar-accent)] transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        {/* Breadcrumb */}
                        <div className="flex items-center gap-1 mb-0.5">
                          {item.breadcrumb.map((crumb, i) => (
                            <span key={i} className="flex items-center gap-1">
                              {i > 0 && <ChevronRight className="h-2.5 w-2.5 text-[var(--muted-foreground)] shrink-0" />}
                              <span className={`text-[10px] ${i === item.breadcrumb.length - 1 && item.breadcrumb.length > 1 ? 'text-[var(--sidebar-foreground)] font-medium' : 'text-[var(--muted-foreground)]'}`}>
                                {crumb}
                              </span>
                            </span>
                          ))}
                        </div>
                        {/* Title & subtitle */}
                        {item.breadcrumb.length === 1 && (
                          <p className="text-[13px] font-medium text-[var(--sidebar-foreground)] truncate">{item.title}</p>
                        )}
                        {item.subtitle && (
                          <p className="text-[11px] text-[var(--muted-foreground)] truncate">{item.subtitle}</p>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </SidebarHeader>

      {/* Nav — se oculta mientras buscas */}
      <SidebarContent className="px-2 py-3">
        {network && !query.trim() && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                <SidebarMenuItem>
                  <SidebarMenuButton render={<Link href="/red" />} isActive={pathname === '/red'} className="text-[13px] font-semibold h-10 rounded-lg">
                    <CalendarRange className="h-4 w-4 shrink-0" />
                    <span>Calendario operativo</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton render={<Link href="/red/links" />} isActive={pathname === '/red/links'} className="text-[13px] font-medium h-9 rounded-lg">
                    <DollarSign className="h-4 w-4 shrink-0" />
                    <span>Links de pago</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <p className="px-2 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--muted-foreground)]">Sitios</p>
                {network.sites.map(s => (
                  <SidebarMenuItem key={s.key}>
                    <SidebarMenuButton render={<Link href={`/red/${s.key}`} />} isActive={pathname === `/red/${s.key}`} className="text-[13px] font-medium h-9 rounded-lg">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={siteLogo(s.key)} alt="" className="h-5 w-5 shrink-0 rounded bg-white object-contain" />
                      <span className="truncate">{s.name}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
                <p className="px-2 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--muted-foreground)]">Operación</p>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              <style>{`@keyframes qt-spark { 0%,100% { transform: rotate(0) scale(1) } 50% { transform: rotate(18deg) scale(1.2) } }`}</style>
              {(query.trim() ? [] : modules).map(({ href, title, id }) => {
                const Icon = {
                  setup:        Sparkles,
                  appointments: CalendarDays,
                  orders:       ShoppingBag,
                  menu:         UtensilsCrossed,
                  patients:     FolderHeart,
                  staff:        staffIcon(organization.business_type),
                  services:     Tag,
                  schedule:     Clock,
                  week:         CalendarRange,
                  properties:   Home,
                  bot:          Bot,
                  reservas:     CalendarDays,
                  mesas:        Armchair,
                  cartelera:    Music,
                  conversations: MessageCircle,
                  whatsapp:     QrCode,
                  finanzas:     DollarSign,
                  analytics:    BarChart2,
                  settings:     Settings,
                  'lab-tests':  FlaskConical,
                  'lab-orders': ClipboardList,
                  'lab-worklist': Microscope,
                  'lab-quotes': FileText,
                }[id] ?? CalendarDays
                return (
                  <SidebarMenuItem key={href}>
                    {id === 'setup' ? (
                      <SidebarMenuButton
                        render={<Link href={href} />}
                        isActive={pathname?.startsWith(href) ?? false}
                        className="text-[13px] font-semibold h-10 rounded-lg mb-1.5 border border-violet-500/40"
                        style={{ background: 'linear-gradient(135deg, rgba(124,58,237,.22), rgba(236,72,153,.18))' }}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-fuchsia-400" style={{ animation: 'qt-spark 2.4s ease-in-out infinite' }} />
                        <span>{title}</span>
                        <span className="ml-auto rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white" style={{ background: 'linear-gradient(135deg,#7c3aed,#ec4899)' }}>IA</span>
                      </SidebarMenuButton>
                    ) : (
                    <SidebarMenuButton
                      render={<Link href={network && id === 'appointments' ? `${href}?view=calendar` : href} />}
                      isActive={pathname?.startsWith(href) ?? false}
                      className="text-[13px] font-medium h-9 rounded-lg"
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{title}</span>
                    </SidebarMenuButton>
                    )}
                  </SidebarMenuItem>
                )
              })}
              {query.trim().length > 0 && !showDrop && (
                <p className="text-[12px] text-[var(--muted-foreground)] px-3 py-4 text-center">
                  Sin resultados
                </p>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* Footer */}
      <SidebarFooter className="px-4 py-4 border-t border-[var(--sidebar-border)]">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={handleLogout}
              className="text-[13px] font-medium text-[var(--muted-foreground)] hover:text-red-400 hover:bg-red-500/10 h-9 rounded-lg transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Cerrar sesión</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

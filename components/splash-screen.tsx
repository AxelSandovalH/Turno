'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import gsap from 'gsap'
import { TurnoLogo } from '@/components/ui/turno-logo'

// Camino de compra: registro, pago y el asistente de configuración. Ahí la cortinilla corta el ritmo
// (cada paso sería otra pantalla negra de casi 3 s), así que no se muestra. En el resto sigue igual.
const FUNNEL = ['/register', '/payment', '/setup', '/onboarding', '/comprar', '/oferta', '/auth']

export function SplashScreen() {
  const ref = useRef<HTMLDivElement>(null)
  const pathname = usePathname() ?? ''
  const skip = FUNNEL.some(p => pathname === p || pathname.startsWith(`${p}/`))
  // En las páginas públicas de eventos el crédito de Pacífico (quien desarrolla QuickTurno) aparece bajo el logo
  const credit = /^\/(registro|carrera)\//.test(pathname)
  // Si la carga empezó en una pantalla del camino de compra, la cortinilla ya cuenta como terminada: sin esto,
  // al navegar después a otra pantalla (p. ej. de /setup a /whatsapp) aparecía el fondo negro y nunca se quitaba
  const [done, setDone] = useState(skip)

  useLayoutEffect(() => {
    // Se muestra en cada carga completa (abrir o refrescar la página). Al cambiar de
    // módulo no se repite porque este componente vive en el layout raíz y no se remonta.
    const el = ref.current
    if (!el || skip) return

    const logo = el.querySelectorAll('[data-splash-logo]')

    const tl = gsap.timeline({
      onComplete: () => {
        setDone(true)
      },
    })

    tl
      .fromTo(logo,
        { scale: 0.6, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.7, ease: 'back.out(1.4)' }
      )
      .to({}, { duration: 0.8 })
      .to(logo, { y: -20, opacity: 0, duration: 0.45, ease: 'power3.in' })
      .to(el, { yPercent: -100, duration: 0.7, ease: 'power3.inOut' }, '-=0.1')
    // Solo al montar: si se llegó por una pantalla del camino de compra no hay animación que correr
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (done || skip) return null

  return (
    <div
      ref={ref}
      className="fixed inset-0 z-[9999] bg-[#0c0c0c] flex items-center justify-center"
      style={{ pointerEvents: 'none' }}
    >
      <div className="flex flex-col items-center gap-6">
        <div data-splash-logo style={{ opacity: 0, color: '#ffffff' }}>
          <TurnoLogo height={100} />
        </div>
        {credit && (
          <div data-splash-logo className="flex items-center gap-2.5 text-[11px] font-medium uppercase tracking-[0.25em] text-white/45" style={{ opacity: 0 }}>
            un desarrollo de
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/pacifico-logo.png" alt="Pacífico" className="h-4 w-auto opacity-80" />
          </div>
        )}
      </div>
    </div>
  )
}

'use client'

import { useFormStatus } from 'react-dom'

type P = { size?: number; className?: string }

/** Anillo clásico: ideal dentro de botones. */
export function RingLoader({ size = 16, className = '' }: P) {
  return (
    <span
      role="status" aria-label="Cargando"
      className={`ld-ring inline-block shrink-0 rounded-full border-2 border-current border-t-transparent ${className}`}
      style={{ width: size, height: size, animation: 'ld-spin .7s linear infinite' }}
    />
  )
}

/** Tres puntos que rebotan: para textos o chips. */
export function DotsLoader({ size = 6, className = '' }: P) {
  return (
    <span role="status" aria-label="Cargando" className={`inline-flex items-center gap-1 ${className}`}>
      {[0, 1, 2].map(i => (
        <span key={i} className="ld-dot rounded-full bg-current"
          style={{ width: size, height: size, animation: 'ld-bounce 1.2s ease-in-out infinite', animationDelay: `${i * 0.16}s` }} />
      ))}
    </span>
  )
}

/** Barras tipo ecualizador: para esperas de varios segundos. */
export function BarsLoader({ size = 20, className = '' }: P) {
  return (
    <span role="status" aria-label="Cargando" className={`inline-flex items-center gap-[3px] ${className}`} style={{ height: size }}>
      {[0, 1, 2, 3].map(i => (
        <span key={i} className="ld-bar w-[3px] rounded-full bg-current"
          style={{ height: '100%', animation: 'ld-bars 1s ease-in-out infinite', animationDelay: `${i * 0.12}s` }} />
      ))}
    </span>
  )
}

/** Pulso concéntrico: para pantallas completas / tarjetas. */
export function PulseLoader({ size = 40, className = '' }: P) {
  return (
    <span role="status" aria-label="Cargando" className={`relative inline-block ${className}`} style={{ width: size, height: size }}>
      {[0, 1].map(i => (
        <span key={i} className="ld-pulse absolute inset-0 rounded-full bg-current"
          style={{ animation: 'ld-pulse 1.4s ease-out infinite', animationDelay: `${i * 0.7}s` }} />
      ))}
    </span>
  )
}

/** Barra indeterminada: para listas o sincronizaciones largas. */
export function SlideBar({ className = '' }: { className?: string }) {
  return (
    <span role="status" aria-label="Cargando" className={`relative block h-1 w-full overflow-hidden rounded-full bg-current/15 ${className}`}>
      <span className="ld-slide absolute inset-y-0 left-0 w-2/5 rounded-full bg-current" style={{ animation: 'ld-slide 1.2s ease-in-out infinite' }} />
    </span>
  )
}

/** Botón de formulario con server action: muestra anillo y texto mientras espera. */
export function PendingButton({
  children, pendingText, className = '',
}: { children: React.ReactNode; pendingText: string; className?: string }) {
  const { pending } = useFormStatus()
  return (
    <button disabled={pending} aria-busy={pending}
      className={`inline-flex items-center justify-center gap-2 disabled:opacity-70 ${className}`}>
      {pending ? <><RingLoader />{pendingText}</> : children}
    </button>
  )
}

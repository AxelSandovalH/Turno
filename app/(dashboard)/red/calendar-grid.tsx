'use client'

import { useState } from 'react'

export interface GridItem { time: string; title: string; who: string; color: string; logo: string | null }
export interface GridDay { key: string; num: number; inMonth: boolean; label: string; items: GridItem[] }

/**
 * Mes de la red. En celular cada día muestra puntos de color (el mes completo cabe sin deslizar) y al tocarlo
 * aparece su detalle abajo; en pantallas anchas cada día lista sus cobros.
 */
export function CalendarGrid({ days, today }: { days: GridDay[]; today: string }) {
  const [selected, setSelected] = useState(() => (days.some(d => d.key === today) ? today : days.find(d => d.inMonth)?.key ?? ''))
  const day = days.find(d => d.key === selected)

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border border-border">
        <div className="grid grid-cols-7">
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <div key={i} className="border-b border-border bg-muted/30 py-1 text-center text-[11px] text-muted-foreground">{d}</div>)}
          {days.map(d => (
            <button
              key={d.key}
              type="button"
              onClick={() => setSelected(d.key)}
              aria-pressed={d.key === selected}
              aria-label={`${d.label}: ${d.items.length} registros`}
              className={`flex h-[clamp(40px,6.5dvh,56px)] min-w-0 flex-col items-center gap-0.5 border-b border-r border-border p-1 text-left md:h-auto md:min-h-[96px] md:items-stretch md:p-1.5 ${d.inMonth ? '' : 'opacity-40'} ${d.key === selected ? 'max-md:bg-primary/10' : ''}`}
            >
              <span className={`inline-grid h-5 w-5 place-items-center rounded-full text-[12px] md:h-6 md:w-6 md:text-[13px] ${d.key === today ? 'bg-primary text-white' : ''}`}>{d.num}</span>
              {/* Celular: puntos */}
              <span className="flex max-w-full items-center justify-center gap-0.5 md:hidden">
                {d.items.slice(0, 3).map((i, n) => <span key={n} className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: i.color }} />)}
                {d.items.length > 3 && <span className="text-[9px] leading-none text-muted-foreground">+{d.items.length - 3}</span>}
              </span>
              {/* Computadora: lista */}
              <span className="hidden space-y-1 md:block">
                {d.items.map((i, n) => (
                  <span key={n} title={`${i.time} ${i.title} ${i.who}`} className="flex items-center gap-1 rounded bg-muted/50 px-1 py-0.5 text-[11px]" style={{ borderLeft: `3px solid ${i.color}` }}>
                    {i.logo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.logo} alt="" className="h-3.5 w-3.5 shrink-0 rounded-sm" />
                    )}
                    <span className="truncate">{i.time} {i.title}{i.who ? ` · ${i.who}` : ''}</span>
                  </span>
                ))}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Detalle del día elegido (celular) */}
      {day && (
        <div className="space-y-1.5 md:hidden">
          <p className="text-sm font-semibold capitalize">{day.label} <span className="font-normal text-muted-foreground">· {day.items.length || 'sin registros'}</span></p>
          {day.items.map((i, n) => (
            <div key={n} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-[13px]" style={{ borderLeft: `3px solid ${i.color}` }}>
              {i.logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.logo} alt="" className="h-5 w-5 shrink-0 rounded" />
              )}
              <div className="min-w-0">
                <p className="truncate">{i.time} {i.title}</p>
                {i.who && <p className="truncate text-xs text-muted-foreground">{i.who}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

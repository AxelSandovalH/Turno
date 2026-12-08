import { Check } from 'lucide-react'
import { WhatsAppLink } from '@/components/landing/whatsapp-link'

type Tokens = { text: string; muted: string; subtle: string; border: string; card: string; accent: string }

interface Case {
  title: string
  organizer: string
  /** Foto del organizador (p. ej. /events/organizadores/nacho.jpg). Sin foto se muestra el marcador. */
  photo?: string
  cover: string
  href: string
  tag: string
  points: string[]
}

const CASES: Case[] = [
  {
    title: 'Dona 5K',
    organizer: 'Nacho',
    cover: '/events/dona5k.jpg',
    href: '/carrera/dona5k',
    tag: 'Carrera con inscripción y donativos',
    points: ['Inscripción y pago en línea', 'Donativos con o sin correr', 'Lista de inscritos descargable'],
  },
  {
    title: 'Kilómetros de Sonrisas',
    organizer: 'Carlo',
    cover: '/events/kilometros-de-sonrisas.jpg',
    href: '/registro/kilometros-de-sonrisas',
    tag: 'Evento gratuito con colecta de juguetes',
    points: ['Registro con folio y QR por WhatsApp', 'Patrocinadores en la página del evento', 'Folios para la rifa'],
  },
]

/** QuickTurno Event Manager: eventos reales hechos con la plataforma. */
export function EventManager({ t }: { t: Tokens }) {
  return (
    <section id="eventos" style={{ borderTop: `1px solid ${t.border}` }}>
      <div className="max-w-5xl mx-auto px-5 py-16 sm:py-24">
        <p className="text-[12px] font-semibold uppercase tracking-widest mb-4" style={{ color: t.accent }}>QuickTurno Event Manager</p>
        <h2 className="text-[30px] sm:text-[42px] font-bold tracking-[-0.02em] mb-4" style={{ color: t.text }}>Tu evento, con su propia página de registro.</h2>
        <p className="text-[15px] max-w-2xl mb-10 leading-relaxed" style={{ color: t.muted }}>
          Carreras, retos y colectas: la gente se inscribe desde su celular y tú ves quién viene, sin hojas de cálculo a mano.
        </p>

        <div className="grid md:grid-cols-2 gap-5">
          {CASES.map(c => (
            <article key={c.href} className="rounded-xl overflow-hidden flex flex-col" style={{ border: `1px solid ${t.border}`, background: t.card }}>
              <a href={c.href} target="_blank" rel="noopener noreferrer" className="block aspect-[4/3] overflow-hidden bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.cover} alt={`Cartel de ${c.title}`} loading="lazy" className="h-full w-full object-contain transition-transform duration-500 hover:scale-[1.03]" />
              </a>
              <div className="p-6 flex flex-col gap-4 flex-1">
                <div>
                  <h3 className="text-[20px] font-bold" style={{ color: t.text }}>{c.title}</h3>
                  <p className="text-[13px]" style={{ color: t.muted }}>{c.tag}</p>
                </div>
                <ul className="space-y-2">
                  {c.points.map(p => (
                    <li key={p} className="flex items-start gap-2 text-[14px]" style={{ color: t.text }}>
                      <Check size={16} className="mt-0.5 shrink-0" style={{ color: t.accent }} />{p}
                    </li>
                  ))}
                </ul>
                <div className="mt-auto flex items-center justify-between gap-3 pt-4" style={{ borderTop: `1px solid ${t.border}` }}>
                  <div className="flex items-center gap-3">
                    {c.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.photo} alt={c.organizer} loading="lazy" className="h-12 w-12 rounded-full object-cover" />
                    ) : (
                      <span role="img" aria-label={`Foto de ${c.organizer} pendiente`} className="grid h-12 w-12 place-items-center rounded-full text-[10px] font-semibold uppercase" style={{ border: `1px dashed ${t.accent}`, color: t.accent }}>Foto</span>
                    )}
                    <div>
                      <p className="text-[14px] font-semibold" style={{ color: t.text }}>{c.organizer}</p>
                      <p className="text-[12px]" style={{ color: t.muted }}>Organizador</p>
                    </div>
                  </div>
                  <a href={c.href} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold underline underline-offset-4" style={{ color: t.accent }}>Ver evento</a>
                </div>
              </div>
            </article>
          ))}
        </div>

        <WhatsAppLink section="eventos" message="Hola, quiero QuickTurno Event Manager para mi evento." className="mt-8 inline-block text-[14px] font-semibold px-6 py-3 rounded-md text-white transition-opacity hover:opacity-90" style={{ background: t.accent }}>
          Quiero esto para mi evento
        </WhatsAppLink>
      </div>
    </section>
  )
}

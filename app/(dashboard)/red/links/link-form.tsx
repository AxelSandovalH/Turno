'use client'

import { RingLoader } from '@/components/ui/loaders'
import { useRef, useState } from 'react'

export type CreateResult = { url: string } | { error: string }

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

export function CopyButton({ url, big }: { url: string; big?: boolean }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle')
  return (
    <button
      type="button"
      onClick={async () => { setState((await copy(url)) ? 'ok' : 'fail'); setTimeout(() => setState('idle'), 2000) }}
      className={`shrink-0 rounded-lg bg-violet-600 font-medium text-white ${big ? 'px-4 py-2 text-sm' : 'px-3 py-1.5 text-xs'}`}
    >
      {state === 'ok' ? '¡Copiado!' : state === 'fail' ? 'Mantén presionado el link' : 'Copiar'}
    </button>
  )
}

/** Formulario de link de pago: al crearlo lo copia al portapapeles y lo deja a la vista con su botón. */
export function LinkForm({ action, children }: { action: (form: FormData) => Promise<CreateResult>; children: React.ReactNode }) {
  const ref = useRef<HTMLFormElement>(null)
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ url: string; copied: boolean } | null>(null)
  const [error, setError] = useState('')
  const sending = useRef(false)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (sending.current) return // doble clic o doble toque
    sending.current = true
    setBusy(true); setError(''); setMade(null)
    const result = action(new FormData(e.currentTarget))
    // Safari solo deja copiar si se pide dentro del clic: se entrega una promesa del texto
    let copying: Promise<boolean> | null = null
    try {
      const blob = result.then(r => { if (!('url' in r)) throw new Error(r.error); return new Blob([r.url], { type: 'text/plain' }) })
      copying = navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).then(() => true, () => false)
    } catch { /* navegador sin ClipboardItem: se intenta abajo */ }
    try {
      const r = await result
      if ('error' in r) { setError(r.error); return }
      const copied = (copying && (await copying)) || (await copy(r.url))
      setMade({ url: r.url, copied })
      ref.current?.reset()
    } catch {
      setError('No se pudo crear el link. Intenta de nuevo.')
    } finally {
      setBusy(false)
      sending.current = false
    }
  }

  return (
    <div className="space-y-3">
      {made && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
          <p className="mb-2 font-medium">{made.copied ? '✅ Link creado y copiado. Pégalo en el chat del cliente.' : '✅ Link creado. Toca Copiar.'}</p>
          <div className="flex items-center gap-2">
            <input readOnly value={made.url} onFocus={e => e.currentTarget.select()} aria-label="Link de pago nuevo" className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-2 text-xs" />
            <CopyButton url={made.url} big />
          </div>
        </div>
      )}
      {error && <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm">{error}</p>}
      <form ref={ref} onSubmit={submit} className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2">
        {children}
        <button disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-70 sm:col-span-2">{busy ? <><RingLoader />Creando link en Stripe…</> : 'Crear link'}</button>
      </form>
    </div>
  )
}

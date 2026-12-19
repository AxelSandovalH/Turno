'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { formatFolio } from '@/lib/events-free'

export interface FreeEv { id: string; slug: string; title: string; capacity: number | null; event_date: string; folio_prefix: string }
export interface FreeReg { id: string; event_id: string; full_name: string; phone: string; folio: number; party_size: number; whatsapp_consent: boolean; checked_in_at: string | null; confirmation_sent_at: string | null; status: string; created_at: string }
export interface Winner { registration_id: string; event_id: string; drawn_at: string }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' })

/** Escáner QR con la cámara trasera (jsQR, funciona también en iPhone). Llama onCode una vez y se cierra. */
function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0, stopped = false
    const canvas = document.createElement('canvas')
    ;(async () => {
      try {
        const jsQR = (await import('jsqr')).default
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (stopped || !video.current) return
        video.current.srcObject = stream
        await video.current.play()
        const tick = () => {
          const v = video.current
          if (stopped || !v) return
          if (v.readyState >= 2 && v.videoWidth) {
            canvas.width = v.videoWidth; canvas.height = v.videoHeight
            const ctx = canvas.getContext('2d', { willReadFrequently: true })!
            ctx.drawImage(v, 0, 0)
            const qr = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
            if (qr?.data) { stopped = true; onCode(qr.data); return }
          }
          raf = requestAnimationFrame(tick)
        }
        tick()
      } catch {
        setErr('No se pudo abrir la cámara. Revisa los permisos o escribe el folio.')
      }
    })()
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()) }
  }, [onCode])
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/90 p-4">
      {err ? <p className="text-center text-white">{err}</p> : <video ref={video} playsInline muted className="w-full max-w-sm rounded-xl" />}
      <button onClick={onClose} className="rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-black">Cerrar</button>
    </div>
  )
}

export function FreeEventPanel({ ev, regs: initial, winners: initialWinners, baseUrl }: { ev: FreeEv; regs: FreeReg[]; winners: Winner[]; baseUrl: string }) {
  const [regs, setRegs] = useState(initial)
  const [winners, setWinners] = useState(initialWinners)
  const [q, setQ] = useState('')
  const [folio, setFolio] = useState('')
  const [scan, setScan] = useState(false)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<{ folio: string; name: string; already?: boolean; party?: number } | null>(null)
  const [drawn, setDrawn] = useState<{ folio: string; full_name: string } | null>(null)
  const [onlyPresent, setOnlyPresent] = useState(false)

  const active = regs.filter(r => r.status !== 'cancelled')
  const people = active.reduce((s, r) => s + r.party_size, 0)
  const present = active.filter(r => r.checked_in_at)
  const presentPeople = present.reduce((s, r) => s + r.party_size, 0)
  const fol = (n: number) => formatFolio(ev.folio_prefix, n)
  const link = `${baseUrl}/registro/${ev.slug}`

  const rows = useMemo(() => {
    const t = norm(q.trim())
    return active.filter(r => (!onlyPresent || r.checked_in_at) && (!t || norm(r.full_name).includes(t) || norm(fol(r.folio)).includes(t) || String(r.folio) === t.replace(/^0+/, '')))
      .sort((a, b) => a.folio - b.folio)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regs, q, onlyPresent])

  async function checkIn(code: string, undo = false) {
    if (!code.trim() || busy) return
    setBusy(true)
    try {
      const res = await fetch('/api/events/checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event_id: ev.id, folio: code, undo }) })
      const j = await res.json()
      if (!res.ok) { toast.error(j.error ?? 'No se pudo'); setLast(null); return }
      setRegs(rs => rs.map(r => r.id === j.id ? { ...r, checked_in_at: j.checked_in_at } : r))
      if (undo) toast.success(`Check-in quitado: ${j.folio}`)
      else { setLast({ folio: j.folio, name: j.full_name, already: j.already, party: j.party_size }); if (j.already) toast.warning(`${j.folio} ya tenía check-in`); else toast.success(`✅ ${j.folio} · ${j.full_name}`) }
      setFolio('')
    } finally { setBusy(false) }
  }

  async function draw() {
    if (!present.length) return toast.error('Nadie ha hecho check-in todavía')
    setBusy(true)
    try {
      const res = await fetch('/api/events/raffle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event_id: ev.id }) })
      const j = await res.json()
      if (!res.ok) { toast.error(j.error ?? 'No se pudo sortear'); return }
      setDrawn(j)
      setWinners(w => [...w, { registration_id: j.id, event_id: ev.id, drawn_at: new Date().toISOString() }])
    } finally { setBusy(false) }
  }

  async function remindNow() {
    if (busy) return
    const n = regs.filter(r => r.whatsapp_consent && r.status !== 'cancelled').length
    if (!confirm(`¿Mandar ahora el recordatorio por WhatsApp a los registrados con consentimiento (hasta ${n})? Ya no se les mandará a las 8:00 pm.`)) return
    setBusy(true)
    let total = 0, bad = 0
    try {
      for (let i = 0; i < 12; i++) {
        const res = await fetch('/api/events/remind-now', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event_id: ev.id }) })
        const j = await res.json()
        if (!res.ok) { toast.error(j.error ?? 'No se pudo enviar'); break }
        total += j.sent; bad += j.failed
        toast.message(`Enviados ${total}${j.remaining ? ` · faltan ${j.remaining}` : ''}`)
        if (!j.remaining || (!j.sent && j.failed)) break
      }
      if (bad) toast.error(`${bad} no se pudieron enviar. Revisa que WhatsApp esté conectado y vuelve a intentar.`)
      else toast.success(`Recordatorio enviado a ${total}`)
    } finally { setBusy(false) }
  }

  function csv() {
    const head = ['Folio', 'Nombre', 'WhatsApp', 'Personas', 'Acepta WhatsApp', 'Confirmación enviada', 'Registrado', 'Check-in', 'Ganador rifa']
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const won = new Set(winners.map(w => w.registration_id))
    const lines = [...active].sort((a, b) => a.folio - b.folio).map(r => [fol(r.folio), r.full_name, r.phone, r.party_size, r.whatsapp_consent ? 'Sí' : 'No', r.confirmation_sent_at ? 'Sí' : 'No', r.created_at, r.checked_in_at ?? '', won.has(r.id) ? 'Sí' : ''].map(esc).join(','))
    const blob = new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `registrados-${ev.slug}.csv`; a.click()
  }

  const byId = new Map(regs.map(r => [r.id, r]))

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      {scan && <Scanner onCode={c => { setScan(false); checkIn(c) }} onClose={() => setScan(false)} />}

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-xl font-bold">Registrados</h1>
          <p className="text-sm text-zinc-500">{ev.title}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 md:flex">
          <button onClick={() => { navigator.clipboard.writeText(link); toast.success('Link copiado') }} className="rounded-lg border px-3 py-2.5 text-sm">Copiar link</button>
          <button onClick={remindNow} disabled={busy} className="rounded-lg border border-violet-500 px-3 py-2.5 text-sm font-medium text-violet-600 disabled:opacity-60">📲 Enviar recordatorio ahora</button>
          <button onClick={csv} className="rounded-lg bg-green-600 px-3 py-2.5 text-sm font-medium text-white">Exportar CSV</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border p-4"><p className="text-xs text-zinc-500">Registros</p><p className="text-2xl font-bold">{active.length}</p></div>
        <div className="rounded-xl border p-4"><p className="text-xs text-zinc-500">Personas</p><p className="text-2xl font-bold">{people}{ev.capacity ? <span className="text-sm font-normal text-zinc-500"> / {ev.capacity}</span> : null}</p></div>
        <div className="rounded-xl border p-4"><p className="text-xs text-zinc-500">Presentes (check-in)</p><p className="text-2xl font-bold">{present.length}</p><p className="text-xs text-zinc-500">{presentPeople} personas</p></div>
        <div className="rounded-xl border p-4"><p className="text-xs text-zinc-500">Ganadores</p><p className="text-2xl font-bold">{winners.length}</p></div>
      </div>

      {/* Check-in */}
      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-semibold">Check-in</h2>
        <form onSubmit={e => { e.preventDefault(); checkIn(folio) }} className="flex gap-2">
          <input value={folio} onChange={e => setFolio(e.target.value)} placeholder={`Folio (${ev.folio_prefix}-0001 o 1)`} inputMode="text" autoCapitalize="characters" className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2.5 text-base" />
          <button disabled={busy} className="rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60">Marcar</button>
          <button type="button" onClick={() => setScan(true)} className="rounded-lg border px-4 py-2.5 text-sm">📷 QR</button>
        </form>
        {last && (
          <p className={`rounded-lg px-3 py-2 text-sm ${last.already ? 'bg-amber-500/15 text-amber-700' : 'bg-green-500/15 text-green-700'}`}>
            {last.already ? '⚠️ Ya estaba registrado como presente: ' : '✅ Presente: '}<b>{last.folio}</b> · {last.name}{last.party && last.party > 1 ? ` · ${last.party} personas` : ''}
          </p>
        )}
      </section>

      {/* Sorteo */}
      <section className="space-y-3 rounded-xl border p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Sorteo</h2>
            <p className="text-xs text-zinc-500">Solo participan los {present.length - winners.filter(w => byId.get(w.registration_id)?.checked_in_at).length} presentes que aún no ganan.</p>
          </div>
          <button onClick={draw} disabled={busy} className="rounded-lg bg-[#b3122e] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">🎁 Sortear</button>
        </div>
        {drawn && (
          <div className="rounded-xl bg-[#b3122e]/10 p-5 text-center">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Ganador</p>
            <p className="text-4xl font-extrabold text-[#b3122e]">{drawn.folio}</p>
            <p className="text-lg font-semibold">{drawn.full_name}</p>
          </div>
        )}
        {winners.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {winners.map(w => { const r = byId.get(w.registration_id); return r && <li key={w.registration_id}><b>{fol(r.folio)}</b> · {r.full_name} <span className="text-zinc-500">({hhmm(w.drawn_at)})</span></li> })}
          </ol>
        )}
      </section>

      {/* Lista */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nombre o folio" className="w-full rounded-lg border bg-background px-3 py-2.5 text-base md:max-w-sm" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyPresent} onChange={e => setOnlyPresent(e.target.checked)} /> Solo presentes</label>
        <span className="text-sm text-zinc-500 md:ml-auto">{rows.length} resultados</span>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900"><tr>{['Folio', 'Nombre', 'WhatsApp', 'Pers.', 'Check-in', ''].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-t">
                <td className="px-3 py-2 font-mono font-semibold">{fol(r.folio)}</td>
                <td className="px-3 py-2">{r.full_name}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.phone}{!r.whatsapp_consent && <span className="ml-1 text-xs text-zinc-400" title="No aceptó mensajes">🔕</span>}</td>
                <td className="px-3 py-2">{r.party_size}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.checked_in_at ? `✅ ${hhmm(r.checked_in_at)}` : '—'}</td>
                <td className="px-3 py-2 text-right">
                  {r.checked_in_at
                    ? <button onClick={() => checkIn(fol(r.folio), true)} className="text-xs text-zinc-500 hover:underline">Quitar</button>
                    : <button onClick={() => checkIn(fol(r.folio))} className="rounded-md bg-violet-600 px-2.5 py-1 text-xs font-medium text-white">Presente</button>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="px-3 py-6 text-center text-zinc-500">Sin resultados.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

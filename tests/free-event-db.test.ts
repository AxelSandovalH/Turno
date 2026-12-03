import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

// Corre las migraciones reales de eventos sobre un Postgres en memoria (PGlite) con lo mínimo de Supabase simulado
const migration = (f: string) => readFileSync(join(__dirname, '..', 'supabase', 'migrations', f), 'utf8')

let db: PGlite
let orgId: string
let eventId: string

type Reg = { out_status: string; out_id: string | null; out_folio: number | null; out_spots: number | null }
async function register(phone: string, party = 1, slug = 'ks') {
  const { rows } = await db.query<Reg>('select * from register_free_event($1, $2, $3, $4, true)', [slug, `Persona ${phone}`, phone, party])
  return rows[0]
}
async function draw() {
  const { rows } = await db.query<{ out_id: string; out_folio: number; out_name: string }>('select * from draw_event_winner($1, $2)', [eventId, orgId])
  return rows[0]
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table organizations (id uuid primary key default gen_random_uuid(), name text);
    create function public.current_organization_id() returns uuid language sql as $$ select null::uuid $$;
  `)
  for (const f of ['056_events.sql', '058_events_packages_gallery.sql', '059_events_donations.sql', '068_free_event_folios.sql']) await db.exec(migration(f))
  orgId = (await db.query<{ id: string }>(`insert into organizations (name) values ('Org') returning id`)).rows[0].id
})

beforeEach(async () => {
  await db.exec('delete from event_raffle_winners; delete from event_registrations; delete from events;')
  eventId = (await db.query<{ id: string }>(
    `insert into events (organization_id, slug, title, event_date, price, capacity, folio_prefix)
     values ($1, 'ks', 'Kilómetros de Sonrisas', now() + interval '7 days', 1, 10, 'KS') returning id`, [orgId])).rows[0].id
})

describe('folio único', () => {
  it('asigna folios consecutivos sin repetir', async () => {
    const folios = []
    for (let i = 0; i < 5; i++) folios.push((await register(`31400000${10 + i}`)).out_folio)
    expect(folios).toEqual([1, 2, 3, 4, 5])
  })

  it('no reutiliza el folio de un registro cancelado', async () => {
    await register('3140000001')
    const b = await register('3140000002')
    await db.query(`update event_registrations set status = 'cancelled' where id = $1`, [b.out_id])
    expect((await register('3140000003')).out_folio).toBe(3)
  })

  it('la base rechaza un folio repetido en el mismo evento', async () => {
    await register('3140000001')
    await expect(db.query(
      `insert into event_registrations (event_id, organization_id, full_name, phone, folio) values ($1, $2, 'X', '3149999999', 1)`, [eventId, orgId],
    )).rejects.toThrow(/duplicate key/)
  })
})

describe('duplicados por WhatsApp', () => {
  it('bloquea el mismo número en el mismo evento', async () => {
    expect((await register('3141234567')).out_status).toBe('ok')
    const dup = await register('3141234567')
    expect(dup.out_status).toBe('duplicate')
    expect(dup.out_folio).toBeNull()
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from event_registrations')
    expect(rows[0].n).toBe(1)
  })

  it('permite volver a registrarse si el registro anterior se canceló', async () => {
    const a = await register('3141234567')
    await db.query(`update event_registrations set status = 'cancelled' where id = $1`, [a.out_id])
    expect((await register('3141234567')).out_status).toBe('ok')
  })
})

describe('cupo lleno', () => {
  it('cuenta personas, no registros, y rechaza al pasarse', async () => {
    expect((await register('3140000001', 5)).out_spots).toBe(5)
    expect((await register('3140000002', 4)).out_spots).toBe(1)
    const over = await register('3140000003', 2)
    expect(over.out_status).toBe('full')
    expect(over.out_spots).toBe(1)
    expect((await register('3140000004', 1)).out_status).toBe('ok')
    const full = await register('3140000005', 1)
    expect(full).toMatchObject({ out_status: 'full', out_spots: 0 })
  })

  it('los cancelados liberan lugar', async () => {
    const a = await register('3140000001', 5)
    await register('3140000002', 5)
    expect((await register('3140000003')).out_status).toBe('full')
    await db.query(`update event_registrations set status = 'cancelled' where id = $1`, [a.out_id])
    expect((await register('3140000003')).out_status).toBe('ok')
  })

  it('rechaza grupos fuera de 1 a 5', async () => {
    await expect(register('3140000001', 6)).rejects.toThrow(/party_size/)
    await expect(register('3140000001', 0)).rejects.toThrow(/party_size/)
  })

  it('cierra el registro si el evento ya pasó o está cerrado', async () => {
    await db.query(`update events set is_open = false where id = $1`, [eventId])
    expect((await register('3140000001')).out_status).toBe('closed')
    expect((await register('3140000001', 1, 'no-existe')).out_status).toBe('not_found')
  })
})

describe('sorteo solo entre presentes', () => {
  it('nunca elige a alguien sin check-in y no repite ganador', async () => {
    for (let i = 0; i < 8; i++) await register(`31400000${10 + i}`)
    await db.query(`update event_registrations set checked_in_at = now() where folio in (2, 5, 7)`)
    const won = new Set<number>()
    for (let i = 0; i < 3; i++) won.add((await draw()).out_folio)
    expect([...won].sort()).toEqual([2, 5, 7])
    expect(await draw()).toBeUndefined()
  })

  it('no sortea si nadie hizo check-in', async () => {
    await register('3140000001')
    expect(await draw()).toBeUndefined()
  })

  it('ignora cancelados aunque tengan check-in, y eventos de otra organización', async () => {
    const a = await register('3140000001')
    await register('3140000002')
    await db.query(`update event_registrations set checked_in_at = now()`)
    await db.query(`update event_registrations set status = 'cancelled' where id = $1`, [a.out_id])
    const other = (await db.query<{ id: string }>(`insert into organizations (name) values ('Otra') returning id`)).rows[0].id
    expect((await db.query('select * from draw_event_winner($1, $2)', [eventId, other])).rows).toHaveLength(0)
    expect((await draw()).out_folio).toBe(2)
  })
})

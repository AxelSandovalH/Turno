import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

const migration = (f: string) => readFileSync(join(__dirname, '..', 'supabase', 'migrations', f), 'utf8')

let db: PGlite
let org: string

type R = { out_status: string; out_total: string; out_due: string; out_spots: number }
async function reserve(qty: number, plan = 'full', slug = 'sunrise') {
  const { rows } = await db.query<R>('select * from reserve_experience($1, $2, $3, $4, $5, $6, $7)', [org, slug, qty, 'Persona Prueba', 'p@example.com', '6240000000', plan])
  return rows[0]
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table organizations (id uuid primary key default gen_random_uuid(), name text);
    create function public.current_organization_id() returns uuid language sql as $$ select null::uuid $$;
  `)
  for (const f of ['056_events.sql', '058_events_packages_gallery.sql', '059_events_donations.sql', '071_experiences.sql', '074_experience_seats_balance.sql']) await db.exec(migration(f))
  org = (await db.query<{ id: string }>(`insert into organizations (name) values ('Org') returning id`)).rows[0].id
})

beforeEach(async () => {
  await db.exec('delete from event_registrations; delete from events;')
  await db.query(`insert into events (organization_id, slug, title, event_date, price, capacity, kind) values ($1, 'sunrise', 'Sunrise', now() + interval '7 days', 1690, 5, 'experience')`, [org])
})

describe('reservar experiencia', () => {
  it('cobra el total o el 50% de apartado', async () => {
    expect(Number((await reserve(2)).out_due)).toBe(3380)
    const d = await reserve(1, 'deposit')
    expect([Number(d.out_total), Number(d.out_due)]).toEqual([1690, 845])
  })
  it('no sobrevende el cupo', async () => {
    expect((await reserve(4)).out_status).toBe('ok')
    const r = await reserve(2)
    expect([r.out_status, r.out_spots]).toEqual(['full', 1])
  })
  it('libera los pendientes caducados', async () => {
    await reserve(5)
    await db.exec(`update event_registrations set created_at = now() - interval '40 minutes'`)
    expect((await reserve(5)).out_status).toBe('ok')
  })
  it('rechaza experiencias cerradas o inexistentes', async () => {
    expect((await reserve(1, 'full', 'otra')).out_status).toBe('closed')
  })
  it('descuenta los lugares vendidos por fuera', async () => {
    await db.exec('update events set external_seats = 3')
    const r = await reserve(3)
    expect([r.out_status, r.out_spots]).toEqual(['full', 2])
    expect((await reserve(2)).out_status).toBe('ok')
  })
  it('pasada la fecha límite del saldo cobra completo', async () => {
    await db.exec('update events set balance_due_date = current_date - 1')
    expect(Number((await reserve(1, 'deposit')).out_due)).toBe(1690)
    await db.exec('update events set balance_due_date = current_date + 3')
    expect(Number((await reserve(1, 'deposit')).out_due)).toBe(845)
  })
})

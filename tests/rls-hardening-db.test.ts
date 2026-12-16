/**
 * Permisos reales (Postgres en memoria) sobre TODAS las migraciones: primero reproduce
 * las cuatro fallas con el esquema anterior a la 073 y luego comprueba que la 073 las cierra.
 * auth.uid()/auth.jwt() y los privilegios por defecto imitan a Supabase.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { beforeAll, describe, expect, it } from 'vitest'

const DIR = join(__dirname, '..', 'supabase', 'migrations')
const migration = (f: string) => readFileSync(join(DIR, f), 'utf8')
const FIX = '073_rls_hardening.sql'

const ANA = '00000000-0000-0000-0000-00000000000a'

let db: PGlite
let orgA: string
let orgB: string
let branchesBefore: number

/** Como PostgREST: cambia al rol de la petición y pone los claims del JWT. */
async function as<T = Record<string, unknown>>(role: 'anon' | 'authenticated' | 'service_role', query: string, params: unknown[] = []) {
  const claims = role === 'authenticated' ? { sub: ANA, user_metadata: { organization_id: orgA }, app_metadata: { organization_id: orgA } } : {}
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)])
  await db.exec(`set role ${role}`)
  try { return await db.query<T>(query, params) } finally { await db.exec('reset role') }
}

const id = async (query: string, params: unknown[] = []) => (await db.query<{ id: string }>(query, params)).rows[0].id

/** Deja la base como estaba antes de la 073 y con dos negocios con datos. */
async function setup() {
  db = new PGlite({ extensions: { pg_trgm, uuid_ossp } })
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now(),
      raw_user_meta_data jsonb, raw_app_meta_data jsonb);
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
    create publication supabase_realtime;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `)
  for (const f of readdirSync(DIR).filter(f => f.endsWith('.sql') && f < FIX).sort()) {
    await db.exec(migration(f)).catch(e => { throw new Error(`${f}: ${e.message}`) })
  }

  const newOrg = (name: string, phone: string) =>
    id('insert into organizations (name, slug, whatsapp_number) values ($1, $1, $2) returning id', [name, phone])
  orgA = await newOrg('a', '1')
  orgB = await newOrg('b', '2')
  for (const org of [orgA, orgB]) {
    const customer = await id(`insert into customers (organization_id, name, phone) values ($1, 'paciente', '10') returning id`, [org])
    const branch = await id(`insert into branches (organization_id, name) values ($1, 'centro') returning id`, [org])
    const staff = await id(`insert into staff (organization_id, name) values ($1, 'terapeuta') returning id`, [org])
    const service = await id(`insert into services (organization_id, name, duration_minutes, price) values ($1, 'sesión', 30, 500) returning id`, [org])
    await db.query(
      `insert into appointments (organization_id, branch_id, customer_id, staff_id, service_id, starts_at, ends_at, status)
       values ($1, $2, $3, $4, $5, now() + interval '1 day', now() + interval '1 day 30 minutes', 'confirmed')`,
      [org, branch, customer, staff, service])
    await db.query(`insert into payments (organization_id, customer_id, amount, status) values ($1, $2, 500, 'paid')`, [org, customer])
  }
  // La 072 lee la pertenencia de auth.users; el esquema anterior, del JWT
  await db.query('insert into auth.users (id, raw_app_meta_data) values ($1, $2)', [ANA, JSON.stringify({ organization_id: orgA })])
  branchesBefore = await branchCount()
}

const branchCount = async () => Number((await db.query<{ n: string }>('select count(*) n from branches')).rows[0].n)
const orgsSeen = async (role: 'anon' | 'authenticated', view: string) =>
  (await as<{ organization_id: string }>(role, `select organization_id from ${view}`)).rows.map(r => r.organization_id).sort()
const insertOwner = () => as('service_role',
  `insert into staff (organization_id, name, role, is_owner, email, is_active) values ($1, 'Dueña', 'Dueño', true, 'd@example.com', true)`, [orgA])

const VIEWS = ['patient_next_appointment', 'patient_payment_summary']
// Lo que escriben desde el navegador settings-form.tsx y menu-manager.tsx
const CLIENT_COLUMNS: Record<string, unknown> = {
  name: 'Nuevo', slug: 'nuevo', whatsapp_number: '99', phone: '98', address: 'calle 1', timezone: 'America/Mazatlan',
  welcome_message: 'hola', away_message: 'adiós', primary_color: '#000000', logo_url: 'https://example.com/l.png',
  deposit_enabled: true, deposit_amount: 100, order_accepting: false, order_delivery_enabled: false,
  order_pickup_enabled: false, order_delivery_fee: 10, order_min_amount: 50, catalog_enabled: false,
}
const BILLING: [string, unknown][] = [
  ['subscription_status', 'active'], ['trial_ends_at', '2099-01-01'], ['paid_until', '2099-01-01'], ['payment_mode', 'prepaid'],
  ['whatsapp_bot_enabled', true], ['is_founder_fallback', true], ['is_active', true], ['suspended_at', null],
  ['stripe_customer_id', 'cus_otro'], ['stripe_subscription_id', 'sub_otro'], ['last_prepaid_session_id', 'cs_x'],
  ['ultramsg_instance', 'instance1'], ['trial_limit_notified_at', '2099-01-01'],
]
const setColumn = (column: string, value: unknown, org = orgA) =>
  as('authenticated', `update organizations set ${column} = $1 where id = $2`, [value, org])

beforeAll(setup, 60_000)

describe('antes de la 073 (las fallas)', () => {
  it.each(VIEWS)('anon y un usuario de A leen los dos negocios en %s', async view => {
    expect(await orgsSeen('anon', view)).toEqual([orgA, orgB].sort())
    expect(await orgsSeen('authenticated', view)).toEqual([orgA, orgB].sort())
  })
  it('anon crea sucursales en cualquier negocio', async () => {
    await as('anon', `select create_default_branch($1, 'intrusa')`, [orgB])
    expect(await branchCount()).toBe(branchesBefore + 1)
    await db.exec(`delete from branches where name = 'intrusa'`)
  })
  it('un usuario se activa la suscripción solo', async () => {
    await setColumn('subscription_status', 'active')
    const { rows } = await db.query('select subscription_status from organizations where id = $1', [orgA])
    expect(rows).toEqual([{ subscription_status: 'active' }])
    await db.query(`update organizations set subscription_status = 'trialing' where id = $1`, [orgA])
  })
  it('el alta del dueño falla porque staff.email no existe', async () => {
    await expect(insertOwner()).rejects.toThrow(/column "email" of relation "staff" does not exist/)
  })
})

describe('con la 073', () => {
  beforeAll(async () => {
    await db.exec(migration(FIX))
    await db.exec(migration(FIX)) // se puede repetir
  })

  it.each(VIEWS)('%s: anon no entra y cada usuario ve solo su negocio', async view => {
    await expect(orgsSeen('anon', view)).rejects.toThrow(/permission denied/)
    expect(await orgsSeen('authenticated', view)).toEqual([orgA])
    await expect(as('authenticated', `delete from ${view}`)).rejects.toThrow(/permission denied|cannot delete/)
  })

  it.each(['anon', 'authenticated'] as const)('%s no puede ejecutar create_default_branch', async role => {
    await expect(as(role, `select create_default_branch($1, 'intrusa')`, [orgB])).rejects.toThrow(/permission denied/)
    expect(await branchCount()).toBe(branchesBefore)
  })
  it('el servidor sí puede', async () => {
    await as('service_role', `select create_default_branch($1, 'norte')`, [orgA])
    expect(await branchCount()).toBe(branchesBefore + 1)
  })

  it.each(BILLING)('un usuario no puede cambiar %s', async (column, value) => {
    await expect(setColumn(column, value)).rejects.toThrow(/permission denied/)
  })
  it('sigue guardando la configuración de su negocio', async () => {
    const cols = Object.keys(CLIENT_COLUMNS)
    const r = await as('authenticated',
      `update organizations set ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} where id = $${cols.length + 1}`,
      [...Object.values(CLIENT_COLUMNS), orgA])
    expect(r.affectedRows).toBe(1)
  })
  it('y no la de otro negocio', async () => {
    expect((await setColumn('name', 'hackeado', orgB)).affectedRows).toBe(0)
  })
  it('el servidor sigue cambiando la facturación', async () => {
    const r = await as('service_role', `update organizations set subscription_status = 'active' where id = $1`, [orgA])
    expect(r.affectedRows).toBe(1)
  })

  it('el alta del dueño entra y los cron encuentran su correo', async () => {
    await insertOwner()
    const { rows } = await as('service_role', `select email from staff where organization_id = $1 and is_owner`, [orgA])
    expect(rows).toEqual([{ email: 'd@example.com' }])
  })
})

// Producción no tiene patient_payment_summary. Va al final porque quita la vista.
describe('con una vista ausente, como en producción', () => {
  it('la 073 y su revisión corren igual', async () => {
    await db.exec('drop view patient_payment_summary')
    await db.exec(migration(FIX))
    await db.exec(readFileSync(join(DIR, '..', 'audits', '073_checks.sql'), 'utf8'))
  })
})

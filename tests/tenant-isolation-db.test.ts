/**
 * RLS real (Postgres en memoria) sobre el esquema inicial: un usuario no puede llegar
 * a otro negocio cambiando su user_metadata. auth.uid()/auth.jwt() imitan a Supabase.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { beforeAll, describe, expect, it } from 'vitest'

const sql = (...p: string[]) => readFileSync(join(__dirname, '..', 'supabase', ...p), 'utf8')

const ANA = '00000000-0000-0000-0000-00000000000a'
const BETO = '00000000-0000-0000-0000-00000000000b'
const NUEVO = '00000000-0000-0000-0000-00000000000c' // sin negocio
const ADMIN = '00000000-0000-0000-0000-00000000000d'
const FALSO = '00000000-0000-0000-0000-00000000000e' // se puso is_platform_admin a sí mismo

let db: PGlite
let orgA: string
let orgB: string

/** Como PostgREST: rol `authenticated` + claims del JWT sacados de la fila actual del usuario. */
async function asUser<T>(userId: string, query: string, params: unknown[] = []) {
  const { rows } = await db.query<{ claims: string }>(
    `select json_build_object('sub', id, 'user_metadata', raw_user_meta_data, 'app_metadata', raw_app_meta_data)::text as claims from auth.users where id = $1`, [userId])
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [rows[0].claims])
  await db.exec('set role authenticated')
  try { return await db.query<T>(query, params) } finally { await db.exec('reset role') }
}

/** Lo que hace `supabase.auth.updateUser({ data })`: el usuario reescribe su user_metadata. */
const updateOwnMetadata = (userId: string, data: object) =>
  db.query(`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || $2::jsonb where id = $1`, [userId, JSON.stringify(data)])

const customers = async (userId: string) =>
  (await asUser<{ name: string }>(userId, 'select name from customers order by name')).rows.map(r => r.name)

const appMeta = async (userId: string) =>
  (await db.query<{ m: Record<string, unknown> | null }>('select raw_app_meta_data as m from auth.users where id = $1', [userId])).rows[0].m ?? {}

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm, uuid_ossp } })
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now(),
      created_at timestamptz default now(), last_sign_in_at timestamptz,
      raw_user_meta_data jsonb, raw_app_meta_data jsonb);
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to authenticated;
    grant execute on all functions in schema auth to authenticated;
  `)
  await db.exec(sql('migrations', '001_initial_schema.sql'))
  await db.exec('alter table staff add column is_owner boolean not null default false') // de la 015
  await db.exec('grant usage on schema public to authenticated; grant all on all tables in schema public to authenticated;')

  const newOrg = async (name: string, phone: string) =>
    (await db.query<{ id: string }>('insert into organizations (name, slug, whatsapp_number) values ($1, $1, $2) returning id', [name, phone])).rows[0].id
  orgA = await newOrg('a', '1')
  orgB = await newOrg('b', '2')
  await db.query('insert into customers (organization_id, name, phone) values ($1, $2, $3), ($4, $5, $6)', [orgA, 'cliente de A', '10', orgB, 'cliente de B', '20'])

  const newUser = (id: string, email: string, meta: object) =>
    db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, email, JSON.stringify(meta)])
  await newUser(ANA, 'ana@example.com', { organization_id: orgA })
  await newUser(BETO, 'beto@example.com', { organization_id: orgB })
  await newUser(NUEVO, 'nuevo@example.com', {})
  await newUser(ADMIN, 'axesan917@gmail.com', { is_platform_admin: true })
  await newUser(FALSO, 'falso@example.com', { is_platform_admin: true })
  // Acceso al panel de experiencias (lib/experiences-auth.ts): la 072 no debe borrarlo
  await db.query(`update auth.users set raw_app_meta_data = '{"panel_org": "otra-clave"}' where id = $1`, [ANA])
})

describe('antes de la 072 (la falla)', () => {
  it('cambiando su metadata, un usuario lee los clientes de otro negocio', async () => {
    expect(await customers(ANA)).toEqual(['cliente de A'])
    await updateOwnMetadata(ANA, { organization_id: orgB })
    expect(await customers(ANA)).toEqual(['cliente de B'])
    await updateOwnMetadata(ANA, { organization_id: orgA })
  })
})

describe('con la 072', () => {
  beforeAll(async () => { await db.exec(sql('migrations', '072_org_membership_app_metadata.sql')) })

  it('cada usuario existente conserva su negocio', async () => {
    expect(await customers(ANA)).toEqual(['cliente de A'])
    expect(await customers(BETO)).toEqual(['cliente de B'])
    expect(await appMeta(ANA)).toEqual({ organization_id: orgA, panel_org: 'otra-clave' })
  })

  it('cambiar user_metadata no da acceso: ni leer, ni modificar, ni insertar en otro negocio', async () => {
    await updateOwnMetadata(ANA, { organization_id: orgB })
    expect(await customers(ANA)).toEqual(['cliente de A'])
    expect((await asUser<{ id: string }>(ANA, 'select id from organizations')).rows.map(r => r.id)).toEqual([orgA])
    expect((await asUser(ANA, `update customers set name = 'x' where organization_id = $1`, [orgB])).affectedRows).toBe(0)
    expect((await asUser(ANA, 'delete from customers where organization_id = $1', [orgB])).affectedRows).toBe(0)
    await expect(asUser(ANA, `insert into customers (organization_id, name, phone) values ($1, 'intruso', '30')`, [orgB])).rejects.toThrow(/row-level security/)
    expect(await customers(BETO)).toEqual(['cliente de B'])
  })

  it('una cuenta sin negocio no ve nada aunque se ponga uno', async () => {
    await updateOwnMetadata(NUEVO, { organization_id: orgB })
    expect(await customers(NUEVO)).toEqual([])
  })

  it('volver a correr la migración no convierte la metadata manipulada en permiso', async () => {
    await db.exec(sql('migrations', '072_org_membership_app_metadata.sql'))
    expect((await appMeta(ANA)).organization_id).toBe(orgA)
  })

  it('solo los correos de la lista quedan como administradores', async () => {
    expect((await appMeta(ADMIN)).is_platform_admin).toBe(true)
    expect((await appMeta(FALSO)).is_platform_admin).toBeUndefined()
  })

  it('un cambio en app_metadata aplica al instante, sin renovar el token', async () => {
    await db.query(`update auth.users set raw_app_meta_data = '{}' where id = $1`, [BETO])
    expect(await customers(BETO)).toEqual([])
  })

  it('guarda el respaldo original y los usuarios no pueden leerlo', async () => {
    const { rows } = await db.query<{ org: string }>(`select raw_user_meta_data ->> 'organization_id' as org from private.auth_metadata_backup_072 where user_id = $1`, [ANA])
    expect(rows[0].org).toBe(orgA)
    await expect(asUser(ANA, 'select * from private.auth_metadata_backup_072')).rejects.toThrow(/permission denied/)
  })

  it('la auditoría previa corre y señala al que dice ser admin', async () => {
    const { rows } = await db.query<{ email: string; revisar: string[] }>(sql('audits', '072_pre_apply.sql'))
    expect(rows.find(r => r.email === 'falso@example.com')?.revisar).toContain('DICE SER ADMIN DE PLATAFORMA')
  })
})

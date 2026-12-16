-- =============================================================================
-- SEGURIDAD: la pertenencia a un negocio deja de salir de user_metadata
-- =============================================================================
-- user_metadata lo puede editar el propio usuario (supabase.auth.updateUser), así
-- que cualquiera podía apuntarse al organization_id de otro negocio, o darse
-- is_platform_admin. La fuente de verdad pasa a ser app_metadata, que solo se
-- escribe con la service role.
--
-- ORDEN DE DESPLIEGUE (ver supabase/audits/072_README.md):
--   1) correr supabase/audits/072_pre_apply.sql y revisar  2) aplicar esta
--   migración  3) desplegar el código de inmediato.
-- =============================================================================

begin;

-- 1. Respaldo de los metadatos actuales. El esquema `private` no se expone por la API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.auth_metadata_backup_072 (
  user_id            uuid primary key,
  email              text,
  raw_user_meta_data jsonb,
  raw_app_meta_data  jsonb,
  backed_up_at       timestamptz not null default now()
);

insert into private.auth_metadata_backup_072 (user_id, email, raw_user_meta_data, raw_app_meta_data)
select id, email, raw_user_meta_data, raw_app_meta_data from auth.users
on conflict (user_id) do nothing;

-- 2. Copiar el negocio de cada usuario existente (solo si ese negocio existe).
--    Parte de user_metadata: por eso hay que revisar la auditoría ANTES.
update auth.users u
   set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('organization_id', o.id)
  from public.organizations o
 where o.id::text = u.raw_user_meta_data ->> 'organization_id'
   and not coalesce(u.raw_app_meta_data, '{}'::jsonb) ? 'organization_id';

-- 3. Administradores de la plataforma: lista cerrada (la de scripts/seed-admins.ts).
--    La marca de user_metadata por sí sola NO basta: cualquiera podía ponérsela.
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"is_platform_admin": true}'::jsonb
 where lower(email) in ('axesan917@gmail.com', 'jldelossantos.san@gmail.com')
   and email_confirmed_at is not null
   and raw_user_meta_data ->> 'is_platform_admin' = 'true';

-- 4. Las políticas RLS usan esta función. Lee auth.users (no el JWT) para que un
--    cambio o baja aplique al instante, sin esperar a que se renueve el token.
create or replace function public.current_organization_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select (u.raw_app_meta_data ->> 'organization_id')::uuid from auth.users u where u.id = auth.uid();
$$;

commit;

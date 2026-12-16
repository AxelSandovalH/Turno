-- SOLO LECTURA. Correr en el SQL Editor ANTES de la migración 072.
-- La 072 toma el negocio de cada usuario desde user_metadata (editable por él):
-- aquí aparece todo lo que conviene revisar a mano antes de darlo por bueno.

with claims as (
  select u.id, u.email, u.created_at, u.last_sign_in_at,
         u.raw_user_meta_data ->> 'organization_id' as claimed_org,
         u.raw_user_meta_data ->> 'is_platform_admin' = 'true' as claims_admin
    from auth.users u
)
select c.email, c.id as user_id, c.claimed_org, o.name as negocio, c.created_at as usuario_creado,
       o.created_at as negocio_creado, c.last_sign_in_at,
       array_remove(array[
         case when c.claims_admin then 'DICE SER ADMIN DE PLATAFORMA' end,
         case when c.claimed_org is not null and o.id is null then 'el negocio no existe (no se copia)' end,
         case when o.id is not null and (select count(*) from claims x where x.claimed_org = c.claimed_org) > 1
              then 'varias cuentas en el mismo negocio' end,
         case when o.id is not null and abs(extract(epoch from (o.created_at - c.created_at))) > 3600
              then 'cuenta y negocio creados con más de 1 h de diferencia' end,
         case when o.id is not null and not exists (
                select 1 from public.staff s where s.organization_id = o.id and (s.user_id = c.id or lower(to_jsonb(s) ->> 'email') = lower(c.email)))
              then 'no aparece en el equipo del negocio' end
       ], null) as revisar
  from claims c
  left join public.organizations o on o.id::text = c.claimed_org
 where c.claimed_org is not null or c.claims_admin
 order by cardinality(array_remove(array[
            case when c.claims_admin then 1 end,
            case when o.id is not null and (select count(*) from claims x where x.claimed_org = c.claimed_org) > 1 then 1 end
          ], null)) desc, o.name, c.created_at;

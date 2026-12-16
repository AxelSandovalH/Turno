-- =============================================================================
-- SEGURIDAD: vistas, función y columnas de cobro que la API dejaba abiertas
-- =============================================================================
-- No depende de la 072 y se puede correr más de una vez.
-- Antes y después de aplicarla: supabase/audits/073_checks.sql
-- =============================================================================

begin;

-- 1. Las vistas corrían con los permisos de su dueño (postgres) y se saltaban RLS:
--    con la llave anon se leían citas y pagos de todos los negocios.
-- Producción no tiene todas las vistas de las migraciones: solo se toca la que exista.
do $$
declare v text;
begin
  foreach v in array array['patient_next_appointment', 'patient_payment_summary'] loop
    if to_regclass('public.' || v) is null then continue; end if;
    execute format('alter view public.%I set (security_invoker = true)', v);
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

-- 2. security definer sin comprobar quién llama: solo el servidor.
revoke all on function public.create_default_branch(uuid, text) from public, anon, authenticated;
grant execute on function public.create_default_branch(uuid, text) to service_role;
alter function public.create_default_branch(uuid, text) set search_path = public;

-- 3. La política org_update limita la FILA, no las columnas. El navegador solo puede
--    escribir configuración; cobro, estado y conexiones los escribe el servidor.
--    OJO: una columna nueva que el navegador deba editar hay que añadirla aquí.
revoke update on public.organizations from public, anon, authenticated;
grant update (
  -- app/(dashboard)/settings/settings-form.tsx
  name, slug, whatsapp_number, phone, address, timezone, welcome_message, away_message,
  primary_color, logo_url, deposit_enabled, deposit_amount,
  -- app/(dashboard)/menu/menu-manager.tsx
  order_accepting, order_delivery_enabled, order_pickup_enabled, order_delivery_fee,
  order_min_amount, catalog_enabled
) on public.organizations to authenticated;

-- 4. El alta y los cron usan staff.email, que ninguna migración creaba.
alter table public.staff add column if not exists email text;

commit;

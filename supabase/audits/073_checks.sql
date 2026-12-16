-- Solo lectura. Correr en el SQL editor antes y después de la 073.

-- 1-3. Permisos. Después: todo false salvo vista_authenticated (vacío = la vista no existe).
select has_table_privilege('anon', to_regclass('public.patient_next_appointment'), 'select') as citas_anon,
       has_table_privilege('anon', to_regclass('public.patient_payment_summary'), 'select') as pagos_anon,
       has_table_privilege('authenticated', to_regclass('public.patient_payment_summary'), 'select') as vista_authenticated,
       has_function_privilege('anon', 'public.create_default_branch(uuid,text)', 'execute')  as sucursal_anon,
       has_column_privilege('authenticated', 'public.organizations', 'subscription_status', 'update') as cobro_authenticated;

-- 3. ¿Alguien ya se activó solo? Activos sin suscripción de Stripe ni pago por adelantado.
--    También salen los que activó un administrador de la plataforma: revisar uno por uno.
select id, name, slug, subscription_status, whatsapp_bot_enabled, created_at, updated_at
  from public.organizations
 where subscription_status = 'active' and stripe_subscription_id is null
   and (paid_until is null or paid_until > now() + interval '2 years')
 order by updated_at desc;

-- 4a. ¿Ya existía staff.email en producción (añadida a mano)?
select exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'staff' and column_name = 'email') as staff_email_existe;

-- 4b. Negocios sin fila de dueño (el alta fallaba en silencio). La 073 NO los repara:
--     los avisos de cobro caen a organizations.email y, si está vacío, no se mandan.
select o.id, o.name, o.slug, o.email, o.created_at
  from public.organizations o
 where not exists (select 1 from public.staff s where s.organization_id = o.id and s.is_owner)
 order by o.created_at desc;

-- 2. Sucursales creadas en la última semana, por si hay alguna que nadie reconozca.
select b.id, b.organization_id, b.name, b.created_at
  from public.branches b
 where b.created_at > now() - interval '7 days'
 order by b.created_at desc;

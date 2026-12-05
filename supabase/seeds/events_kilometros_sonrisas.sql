-- Evento gratuito "Kilómetros de Sonrisas 2026" (colecta de juguetes, Manzanillo). Requiere las migraciones 068, 069 y 070.
-- 1) Regístrate en /register con kilometrosdesonrisas@quickturno.app (negocio "Kilómetros de Sonrisas", cualquier giro). 2) Corre este script.
--    Si ese correo no recibe mensajes y la cuenta pide confirmarlo, usa un alias tuyo de Gmail (tucorreo+kilometrosdesonrisas@gmail.com) y cámbialo en v_email.
-- Se puede correr más de una vez: actualiza los datos del evento sin tocar los registros.
-- maps_url y contact_note: si cambian, actualízalos aquí y vuelve a correrlo.
-- Página pública: /registro/kilometros-de-sonrisas · Panel: /inscritos
do $$
declare
  v_email text := 'kilometrosdesonrisas@quickturno.app';
  v_org uuid;
  v_user uuid;
begin
  select (u.raw_user_meta_data->>'organization_id')::uuid, u.id into v_org, v_user from auth.users u where lower(u.email) = lower(v_email);
  if v_org is null then raise exception 'No hay cuenta registrada con ese correo (%)', v_email; end if;

  update public.organizations set business_type = 'events', subscription_status = 'active', whatsapp_bot_enabled = false where id = v_org;
  if not exists (select 1 from public.staff where organization_id = v_org and is_owner) then
    insert into public.staff (organization_id, user_id, name, role, is_owner, is_active)
    select v_org, v_user, o.name, 'Organizador', true, true from public.organizations o where o.id = v_org;
  end if;

  insert into public.events (organization_id, slug, title, subtitle, organizer, description, event_date, location, price, currency, capacity, folio_prefix, packages, image_url,
                             schedule_note, entry_note, raffle_note, maps_url, contact_note, sponsors)
  values (v_org, 'kilometros-de-sonrisas', 'Kilómetros de Sonrisas 2026',
    'Primera edición · Colecta de juguetes para casas hogares y hospitales de Manzanillo',
    'Carlo Barba y THE COAST RUN CLUB',
    '+15 premios en la rifa. Los premios se anunciarán próximamente.',
    -- event_date = hora de llegada; el registro cierra a esta hora
    '2026-12-20 06:15:00-06', 'Unidad Deportiva 5 de Mayo, Manzanillo, Colima',
    1, 'mxn', 300, 'KS',
    '[{"name":"Registro","price":0,"kind":"race","includes":[]}]'::jsonb,
    '/events/kilometros-de-sonrisas.jpg',  -- flyer oficial; el logo va en kilometros-de-sonrisas-logo.png
    'Llegada y colecta: 6:15 a. m. Reto: 7:00 a. m. a 8:00 a. m.',
    'un juguete nuevo, no bélico y sin pilas',
    '+15 premios',
    'https://maps.app.goo.gl/uJnZmMj6sVVD662F9',
    'Carlo Barba · 314 144 1620',
    -- Logos en public/events/sponsors (franja del flyer: node scripts/sponsor-strip.mjs)
    '[{"name":"Careaga Group","logo":"/events/sponsors/careaga.png"},
      {"name":"Transportes Santana","logo":"/events/sponsors/transportes-santana.png"},
      {"name":"Mantra Raves","logo":"/events/sponsors/mantra-raves.png"},
      {"name":"Auto Express Toscano","logo":"/events/sponsors/auto-express-toscano.png"},
      {"name":"Mazda Manzanillo","logo":"/events/sponsors/mazda-manzanillo.png"},
      {"name":"ArtExpress","logo":"/events/sponsors/artexpress.png"},
      {"name":"Laboratorio de Tecnología Dental Manzanillo","logo":"/events/sponsors/laboratorio-dental-manzanillo.png"}]'::jsonb)
  on conflict (slug) do update set
    title = excluded.title, subtitle = excluded.subtitle, organizer = excluded.organizer, description = excluded.description,
    event_date = excluded.event_date, location = excluded.location, capacity = excluded.capacity, folio_prefix = excluded.folio_prefix, image_url = excluded.image_url,
    schedule_note = excluded.schedule_note, entry_note = excluded.entry_note, raffle_note = excluded.raffle_note,
    maps_url = coalesce(excluded.maps_url, events.maps_url), contact_note = coalesce(excluded.contact_note, events.contact_note), sponsors = excluded.sponsors
  where events.organization_id = excluded.organization_id;
end $$;

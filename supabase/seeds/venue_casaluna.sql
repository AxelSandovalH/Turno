-- Tenant Casa Luna (Social Terrace · Las Hadas, Península de Santiago, Manzanillo). Giro 'venue'.
-- 1) Casa Luna se registra en /register (cualquier giro; no hace falta pagar). 2) Cambia v_email por ese correo y
-- v_site por el dominio de su sitio (sin / final; déjalo vacío si aún no existe). 3) Corre este script.
-- Se puede correr más de una vez: actualiza la configuración y no duplica zonas, mesas, menú ni noches.
--
-- Datos reales (de casalunamzo.com y fichas públicas): horario vie–sáb 19:00–02:00, dirección, teléfono, menú,
-- zonas Terrace / Playground y los music curators. PENDIENTES DE CONFIRMAR CON GINNO (marcados ⚠️):
-- distribución y número de mesas, consumos mínimos, Instagram y las fechas y line-ups de la cartelera.
do $$
declare
  v_email text := 'casaluna@quickturno.app';
  v_site text := '';  -- p. ej. https://casaluna.vercel.app
  v_org uuid;
  v_user uuid;
  v_terrace uuid;
  v_playground uuid;
  v_cat uuid;
begin
  select (u.raw_user_meta_data->>'organization_id')::uuid, u.id into v_org, v_user from auth.users u where lower(u.email) = lower(v_email);
  if v_org is null then raise exception 'Casa Luna aún no se registra con ese correo (%)', v_email; end if;

  update public.organizations set
    name = 'Casa Luna', slug = 'casa-luna', business_type = 'venue', subscription_status = 'active',
    timezone = 'America/Mexico_City', currency = 'mxn', whatsapp_bot_enabled = false,
    phone = '+52 33 1007 4489',
    address = 'Vista Hermosa S/N, Las Hadas by Brisas, Península de Santiago, 28868 Manzanillo, Col.',
    venue_settings = jsonb_build_object(
      'nights', jsonb_build_object(
        '5', jsonb_build_object('open', '19:00', 'close', '02:00', 'last_seating', '23:30'),
        '6', jsonb_build_object('open', '19:00', 'close', '02:00', 'last_seating', '23:30')),
      'slot_minutes', 30, 'max_party', 12, 'booking_days', 60, 'auto_confirm', true, 'hold_minutes', 30,
      'code_prefix', 'CL',
      'allowed_origins', to_jsonb(array_remove(array['http://localhost:3000', nullif(v_site, '')], null)),
      'occasions', jsonb_build_array('birthday', 'anniversary', 'business', 'celebration'),
      'public', jsonb_build_object(
        'site_url', v_site,
        'tagline', 'Donde el sonido del mar se encuentra con ritmos curados.',
        'tagline_en', 'Where the sound of the ocean meets curated rhythms.',
        'whatsapp', '523310074489',
        'instagram', '',  -- ⚠️ confirmar cuenta oficial
        'maps_url', 'https://www.google.com/maps/search/?api=1&query=Casa+Luna+Las+Hadas+Manzanillo',
        'latitude', 19.0957, 'longitude', -104.3389,
        'dress_code', 'Elegancia relajada de costa. Lino, blanco y buena actitud.',
        'dress_code_en', 'Relaxed coastal elegance. Linen, white and good energy.',
        'policies', jsonb_build_array('Mayores de 18 años.', 'Tu mesa se sostiene 30 minutos después de tu hora de llegada.', 'Grupos de más de 12 personas y eventos privados: escríbenos.'),
        'policies_en', jsonb_build_array('Ages 18+.', 'Your table is held for 30 minutes after your arrival time.', 'Groups over 12 and private events: message us.')))
  where id = v_org;

  if not exists (select 1 from public.staff where organization_id = v_org and is_owner) then
    insert into public.staff (organization_id, user_id, name, role, is_owner, is_active)
    values (v_org, v_user, 'Ginno Mesina', 'Founder', true, true);
  end if;

  -- Zonas
  insert into public.venue_zones (organization_id, slug, name, name_en, description, description_en, sort_order)
  values (v_org, 'terrace', 'Terrace', 'Terrace',
          'Ingredientes finos, brisa de mar y energía mediterránea. Para compartir la mesa y la conversación al aire libre.',
          'Fine ingredients, sea breeze and effortless Mediterranean energy. A place to share, talk and enjoy the open air.', 1)
  on conflict (organization_id, slug) do update set description = excluded.description, description_en = excluded.description_en;
  insert into public.venue_zones (organization_id, slug, name, name_en, description, description_en, sort_order)
  values (v_org, 'playground', 'Playground', 'Playground',
          'Música curada, coctelería de autor y la noche frente al mar. Para conectar y dejar que la noche suceda.',
          'Curated music, crafted cocktails and an open-air setting by the sea. A space to connect and let the night unfold.', 2)
  on conflict (organization_id, slug) do update set description = excluded.description, description_en = excluded.description_en;
  select id into v_terrace from public.venue_zones where organization_id = v_org and slug = 'terrace';
  select id into v_playground from public.venue_zones where organization_id = v_org and slug = 'playground';

  -- ⚠️ Mesas: distribución tentativa para el plano; ajustar con Ginno (nombres y capacidades).
  -- Los consumos mínimos van en 0 hasta que Ginno los confirme: se capturan desde el panel, en Mesas.
  insert into public.venue_tables (organization_id, zone_id, name, min_guests, max_guests, min_spend, shape, pos_x, pos_y, sort_order) values
    (v_org, v_terrace, 'T1', 1, 2, 0, 'round', 18, 30, 1),
    (v_org, v_terrace, 'T2', 1, 2, 0, 'round', 32, 30, 2),
    (v_org, v_terrace, 'T3', 2, 4, 0, 'square', 50, 28, 3),
    (v_org, v_terrace, 'T4', 2, 4, 0, 'square', 68, 28, 4),
    (v_org, v_terrace, 'T5', 2, 4, 0, 'square', 84, 32, 5),
    (v_org, v_terrace, 'T6', 4, 6, 0, 'square', 26, 66, 6),
    (v_org, v_terrace, 'T7', 4, 6, 0, 'square', 50, 68, 7),
    (v_org, v_terrace, 'T8', 6, 10, 0, 'square', 76, 68, 8),
    (v_org, v_playground, 'P1', 2, 4, 0, 'lounge', 16, 26, 1),
    (v_org, v_playground, 'P2', 2, 4, 0, 'lounge', 36, 20, 2),
    (v_org, v_playground, 'P3', 4, 6, 0, 'lounge', 64, 20, 3),
    (v_org, v_playground, 'P4', 4, 6, 0, 'lounge', 84, 26, 4),
    (v_org, v_playground, 'VIP', 6, 12, 0, 'lounge', 50, 74, 5),
    (v_org, v_playground, 'B1', 1, 2, 0, 'bar', 20, 74, 6),
    (v_org, v_playground, 'B2', 1, 2, 0, 'bar', 80, 74, 7)
  on conflict (zone_id, name) do nothing;

  -- Menú del Dinning Terrace (casalunamzo.com, con la ortografía corregida). Precios en MXN.
  if not exists (select 1 from public.menu_categories where organization_id = v_org) then
    insert into public.menu_categories (organization_id, name, sort_order) values (v_org, 'Para compartir', 1) returning id into v_cat;
    insert into public.menu_items (organization_id, category_id, name, description, price, sort_order) values
      (v_org, v_cat, 'Wedge potatoes', 'Parmesano', 189, 1),
      (v_org, v_cat, 'Carpaccio de betabel', 'Pesto, pistache, menta, queso de cabra', 219, 2),
      (v_org, v_cat, 'Ensalada César', 'Aderezo de la casa', 159, 3),
      (v_org, v_cat, 'Floretes de coliflor', 'Mole de almendra', 219, 4),
      (v_org, v_cat, 'Guacamole de la casa', 'Salsa mexicana, toque de limón', 209, 5);
    insert into public.menu_categories (organization_id, name, sort_order) values (v_org, 'Principales', 2) returning id into v_cat;
    insert into public.menu_items (organization_id, category_id, name, description, price, sort_order) values
      (v_org, v_cat, 'Tuna bowl', 'Arroz, pepino, edamame, elote, chipotle', 289, 1),
      (v_org, v_cat, 'Pasta carbonara', 'Salsa de parmesano, espárragos, parmesano', 269, 2),
      (v_org, v_cat, 'Pasta con camarón', 'Crema de chipotle de la casa, camarón, espárragos', 259, 3),
      (v_org, v_cat, 'Camarón coco', 'Puré de temporada, reducción tropical, teriyaki', 279, 4),
      (v_org, v_cat, 'House burger', 'Queso Oaxaca, wedge potatoes', 259, 5),
      (v_org, v_cat, 'Rib eye', 'Vegetales a la mantequilla, wedge potatoes', 439, 6);
    insert into public.menu_categories (organization_id, name, sort_order) values (v_org, 'Tacos y tostadas', 3) returning id into v_cat;
    insert into public.menu_items (organization_id, category_id, name, description, price, sort_order) values
      (v_org, v_cat, 'Atún oriental', 'Tataki, salsa oriental, vegetales capeados', 309, 1),
      (v_org, v_cat, 'Carpaccio de atún', 'Salsa ponzu, aguacate', 319, 2),
      (v_org, v_cat, 'Tacos crujientes de cochinita pibil', 'Papa, col encurtida', 189, 3),
      (v_org, v_cat, 'Tacos de arrachera', 'Tortilla de maíz azul, costra de queso', 239, 4),
      (v_org, v_cat, 'Tacos de camarón estilo Baja', 'Chipotle', 259, 5),
      (v_org, v_cat, 'Taco de soft-shell crab', 'Harina, costra de queso', 179, 6),
      (v_org, v_cat, 'Tostada de atún', 'Aguacate, germen de cilantro, puntos de chipotle', 159, 7),
      (v_org, v_cat, 'Tostada de mariscos', 'Aguacate, atún, camarón cocido y crudo', 159, 8);
    insert into public.menu_categories (organization_id, name, sort_order) values (v_org, 'Para cerrar', 4) returning id into v_cat;
    insert into public.menu_items (organization_id, category_id, name, description, price, sort_order) values
      (v_org, v_cat, 'Pastel de chocolate', null, 179, 1),
      (v_org, v_cat, 'Cheesecake tropical', 'Frutos rojos', 189, 2);
  end if;

  -- ⚠️ Cartelera de ejemplo con los music curators de la casa: fechas y line-ups por confirmar
  insert into public.events (organization_id, kind, slug, title, title_en, subtitle, genre, description, description_en, event_date, ends_at, location, price, currency, is_open, lineup) values
    (v_org, 'night', 'casa-luna-golden-hour-dic-2026', 'Golden Hour', 'Golden Hour', 'Del atardecer a la pista', 'Melodic house · Organic',
     'Cena con el último sol sobre La Audiencia en la Terrace y, después, un viaje melódico hasta el cierre.',
     'Dinner with the last light over La Audiencia on the Terrace, then a melodic journey until close.',
     '2026-12-04 19:00:00-06', '2026-12-05 02:00:00-06', 'Casa Luna · Las Hadas', 0, 'mxn', true,
     '[{"name":"Ginno Mesina","role":"Founder · Music curator","time":"23:30"},{"name":"The Real Osher","role":"Resident","time":"21:30"}]'::jsonb),
    (v_org, 'night', 'casa-luna-deep-roots-dic-2026', 'Deep Roots', 'Deep Roots', 'Vocales soul y groove de los 70', 'Deep house · Soulful',
     'Groove, voces cálidas y raíces house. Una selección para quienes de verdad aman la música.',
     'Groove, warm vocals and deep-rooted house. A selection for people who truly love the music.',
     '2026-12-05 19:00:00-06', '2026-12-06 02:00:00-06', 'Casa Luna · Las Hadas', 0, 'mxn', true,
     '[{"name":"Karym Navarro","role":"Global talent curator","time":"23:30"},{"name":"Cris","role":"Resident","time":"21:30"}]'::jsonb),
    (v_org, 'night', 'casa-luna-national-sound-dic-2026', 'National Sound', 'National Sound', 'Talento nacional con identidad', 'Organic · Afro house',
     'Ritmos inmersivos y tensión sutil: artistas mexicanos con profundidad, curados por Samir.',
     'Immersive rhythms and subtle tension: Mexican artists with depth, curated by Samir.',
     '2026-12-12 19:00:00-06', '2026-12-13 02:00:00-06', 'Casa Luna · Las Hadas', 0, 'mxn', true,
     '[{"name":"Samir","role":"Booker · National talent","time":"23:30"},{"name":"The Real Osher","role":"Resident","time":"21:30"}]'::jsonb),
    (v_org, 'night', 'casa-luna-nye-2026', 'Año Nuevo frente a la bahía', 'New Year''s Eve by the Bay', 'Cena, fuegos sobre la bahía y house hasta el amanecer', 'Melodic house',
     'Despide el año desde la Torre de Agua con la vista de Manzanillo Se Ilumina sobre las bahías. Cena de temporada y pista hasta el cierre.',
     'Say goodbye to the year from the Water Tower with Manzanillo Se Ilumina over the bays. Seasonal dinner and dance floor until close.',
     '2026-12-31 20:00:00-06', '2027-01-01 03:00:00-06', 'Casa Luna · Las Hadas', 0, 'mxn', true,
     '[{"name":"Ginno Mesina","role":"Founder · Music curator","time":"00:30"},{"name":"Karym Navarro","role":"Global talent curator","time":"22:30"}]'::jsonb)
  on conflict (slug) do nothing;
end $$;

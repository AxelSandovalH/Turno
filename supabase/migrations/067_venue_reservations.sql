-- Giro 'venue': zonas, mesas, reservas por noche y cartelera de noches (eventos con line-up).
-- Solo agrega: no cambia datos existentes de otros giros.

-- Configuración del venue. Todo lo que varía por negocio vive aquí, nunca en código:
--   nights:        { "5": {"open":"19:00","close":"02:00","last_seating":"23:30"}, ... }  (0 = domingo)
--   slot_minutes:  intervalo de horarios de llegada (30)
--   max_party:     personas máximo por reserva en línea (12); más, se canaliza a eventos privados
--   booking_days:  hasta cuántos días adelante se reserva (60)
--   auto_confirm:  confirma sola si hay mesa disponible (true)
--   hold_minutes:  tolerancia de llegada (30)
--   allowed_origins: sitios que pueden consumir la API pública (CORS)
--   public: datos de contacto y marca para el sitio (instagram, maps_url, whatsapp, dress_code, policies...)
alter table organizations add column if not exists venue_settings jsonb not null default '{}'::jsonb;

create table if not exists venue_zones (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  slug             text not null,
  name             text not null,
  name_en          text,
  description      text,
  description_en   text,
  image_url        text,
  sort_order       int not null default 0,
  is_active        boolean not null default true,
  -- Reservable en línea; una zona puede existir solo para el mapa (barra, pista)
  is_bookable      boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (organization_id, slug)
);
create index if not exists venue_zones_org_idx on venue_zones (organization_id, sort_order);

create table if not exists venue_tables (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  zone_id          uuid not null references venue_zones(id) on delete cascade,
  name             text not null,
  min_guests       int not null default 1 check (min_guests > 0),
  max_guests       int not null default 4 check (max_guests >= min_guests),
  min_spend        numeric(10,2) not null default 0 check (min_spend >= 0),
  shape            text not null default 'round' check (shape in ('round','square','lounge','bar')),
  -- Posición en el plano, en % del ancho/alto (0–100)
  pos_x            numeric(5,2) not null default 50,
  pos_y            numeric(5,2) not null default 50,
  sort_order       int not null default 0,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (zone_id, name)
);
create index if not exists venue_tables_org_idx on venue_tables (organization_id, zone_id);

-- Eventos: además de carreras ('race'), noches de la cartelera ('night') con line-up y entrada libre posible
alter table events add column if not exists kind text not null default 'race';
do $$ begin
  alter table events add constraint events_kind_check check (kind in ('race','night'));
exception when duplicate_object then null; end $$;
alter table events add column if not exists lineup  jsonb not null default '[]'::jsonb;   -- [{name, role, time, bio, link}]
alter table events add column if not exists ends_at timestamptz;
alter table events add column if not exists title_en text;
alter table events add column if not exists description_en text;
alter table events add column if not exists genre text;                                   -- "Melodic house · Organic"
-- Una noche puede ser de entrada libre: el precio deja de ser obligatorio > 0
alter table events drop constraint if exists events_price_check;
do $$ begin
  alter table events add constraint events_price_check check (price >= 0);
exception when duplicate_object then null; end $$;
create index if not exists events_org_date_idx on events (organization_id, event_date);

create table if not exists reservations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  -- Código corto que el cliente ve (CL-7K2Q) y token largo para su pase digital
  code             text not null,
  public_token     text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  event_id         uuid references events(id) on delete set null,
  zone_id          uuid references venue_zones(id) on delete set null,
  table_id         uuid references venue_tables(id) on delete set null,
  service_date     date not null,                 -- la "noche" (una reserva a la 1 am sigue siendo de la noche anterior)
  arrival_time     text not null check (arrival_time ~ '^\d{2}:\d{2}$'),
  party_size       int not null check (party_size between 1 and 60),
  customer_id      uuid references customers(id) on delete set null,
  customer_name    text not null,
  customer_phone   text not null,
  customer_email   text,
  occasion         text,                          -- cumpleaños, aniversario, negocios...
  notes            text,
  lang             text not null default 'es' check (lang in ('es','en')),
  status           text not null default 'pending'
                   check (status in ('pending','confirmed','waitlist','seated','completed','no_show','cancelled')),
  source           text not null default 'web' check (source in ('web','whatsapp','phone','walk_in','manual')),
  deposit_amount   numeric(10,2) not null default 0,
  deposit_status   text not null default 'none' check (deposit_status in ('none','pending','paid','refunded')),
  stripe_session_id text,
  internal_notes   text,
  seated_at        timestamptz,
  cancelled_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, code)
);
create index if not exists reservations_org_date_idx on reservations (organization_id, service_date, status);
-- Una mesa no se puede dar dos veces la misma noche (las canceladas/no-show la liberan)
create unique index if not exists reservations_one_table_per_night
  on reservations (table_id, service_date)
  where table_id is not null and status in ('pending','confirmed','seated','completed');

create or replace function public.touch_reservations_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists trg_reservations_updated_at on reservations;
create trigger trg_reservations_updated_at before update on reservations
  for each row execute function public.touch_reservations_updated_at();

alter table venue_zones  enable row level security;
alter table venue_tables enable row level security;
alter table reservations enable row level security;
drop policy if exists venue_zones_org on venue_zones;
create policy venue_zones_org on venue_zones for all using (organization_id = public.current_organization_id());
drop policy if exists venue_tables_org on venue_tables;
create policy venue_tables_org on venue_tables for all using (organization_id = public.current_organization_id());
drop policy if exists reservations_org on reservations;
create policy reservations_org on reservations for all using (organization_id = public.current_organization_id());

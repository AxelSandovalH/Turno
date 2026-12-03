-- Eventos gratuitos con folio (p. ej. "Kilómetros de Sonrisas"): registro sin pago, folio consecutivo por evento,
-- cupo por personas, check-in el día del evento y rifa entre presentes.
-- Un evento usa este flujo cuando tiene folio_prefix (su página es /registro/[slug]).

alter table events add column if not exists folio_prefix text check (folio_prefix is null or folio_prefix ~ '^[A-Z]{1,5}$');

alter table event_registrations add column if not exists folio int;
alter table event_registrations add column if not exists party_size int not null default 1 check (party_size between 1 and 5);
alter table event_registrations add column if not exists whatsapp_consent boolean not null default false;
alter table event_registrations add column if not exists checked_in_at timestamptz;
alter table event_registrations add column if not exists confirmation_sent_at timestamptz;
alter table event_registrations add column if not exists reminder_day_before_at timestamptz;
alter table event_registrations add column if not exists reminder_morning_at timestamptz;

-- Folio único por evento y un solo registro activo por número de WhatsApp (solo aplica a registros con folio)
create unique index if not exists event_registrations_folio_uniq on event_registrations (event_id, folio) where folio is not null;
create unique index if not exists event_registrations_free_phone_uniq on event_registrations (event_id, phone) where folio is not null and status <> 'cancelled';

create table if not exists event_raffle_winners (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references events(id) on delete cascade,
  organization_id  uuid not null references organizations(id) on delete cascade,
  registration_id  uuid not null unique references event_registrations(id) on delete cascade,
  drawn_at         timestamptz not null default now()
);
create index if not exists event_raffle_winners_event_idx on event_raffle_winners (event_id, drawn_at);
alter table event_raffle_winners enable row level security;
drop policy if exists event_raffle_winners_org on event_raffle_winners;
create policy event_raffle_winners_org on event_raffle_winners for all using (organization_id = public.current_organization_id());

-- Registro atómico: bloquea el evento, revisa duplicado y cupo, y asigna el siguiente folio.
-- out_status: ok | not_found | closed | duplicate | full (out_spots = lugares que quedan)
create or replace function public.register_free_event(p_slug text, p_full_name text, p_phone text, p_party_size int, p_consent boolean)
returns table (out_status text, out_id uuid, out_folio int, out_spots int)
language plpgsql security definer set search_path = public as $$
declare
  ev events%rowtype;
  v_used int;
  v_next int;
  v_id uuid;
begin
  if p_party_size is null or p_party_size < 1 or p_party_size > 5 then
    raise exception 'party_size fuera de rango';
  end if;

  select * into ev from events e where e.slug = p_slug and e.folio_prefix is not null for update;
  if not found then
    return query select 'not_found'::text, null::uuid, null::int, null::int; return;
  end if;
  if not ev.is_open or ev.event_date < now() then
    return query select 'closed'::text, null::uuid, null::int, null::int; return;
  end if;

  if exists (select 1 from event_registrations r where r.event_id = ev.id and r.phone = p_phone and r.folio is not null and r.status <> 'cancelled') then
    return query select 'duplicate'::text, null::uuid, null::int, null::int; return;
  end if;

  select coalesce(sum(r.party_size), 0) into v_used from event_registrations r
   where r.event_id = ev.id and r.folio is not null and r.status <> 'cancelled';
  if ev.capacity is not null and v_used + p_party_size > ev.capacity then
    return query select 'full'::text, null::uuid, null::int, greatest(ev.capacity - v_used, 0); return;
  end if;

  select coalesce(max(r.folio), 0) + 1 into v_next from event_registrations r where r.event_id = ev.id;

  insert into event_registrations (event_id, organization_id, full_name, phone, status, amount, paid_at, kind, folio, party_size, whatsapp_consent)
  values (ev.id, ev.organization_id, p_full_name, p_phone, 'paid', 0, now(), 'race', v_next, p_party_size, coalesce(p_consent, false))
  returning id into v_id;

  return query select 'ok'::text, v_id, v_next,
    case when ev.capacity is null then null else ev.capacity - v_used - p_party_size end;
end $$;

-- Rifa: elige al azar un registro con check-in que aún no haya ganado. Devuelve 0 filas si no queda nadie.
create or replace function public.draw_event_winner(p_event_id uuid, p_org_id uuid)
returns table (out_id uuid, out_folio int, out_name text)
language plpgsql security definer set search_path = public as $$
declare
  v_reg event_registrations%rowtype;
begin
  perform 1 from events e where e.id = p_event_id and e.organization_id = p_org_id for update;
  if not found then return; end if;

  select r.* into v_reg from event_registrations r
   where r.event_id = p_event_id and r.folio is not null and r.status <> 'cancelled' and r.checked_in_at is not null
     and not exists (select 1 from event_raffle_winners w where w.registration_id = r.id)
   order by random() limit 1;
  if not found then return; end if;

  insert into event_raffle_winners (event_id, organization_id, registration_id) values (p_event_id, p_org_id, v_reg.id);
  return query select v_reg.id, v_reg.folio, v_reg.full_name;
end $$;

-- Solo el servidor (service role) las llama
revoke all on function public.register_free_event(text, text, text, int, boolean) from public, anon, authenticated;
revoke all on function public.draw_event_winner(uuid, uuid) from public, anon, authenticated;

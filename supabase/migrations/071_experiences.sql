-- Experiencias con cupo (clubes de bienestar, talleres): varios lugares por reserva y apartado con anticipo.
-- Solo agrega: no cambia datos de carreras ni de la cartelera.
alter table organizations add column if not exists venue_settings jsonb not null default '{}'::jsonb;

alter table events drop constraint if exists events_kind_check;
alter table events add column if not exists kind text not null default 'race';
alter table events add constraint events_kind_check check (kind in ('race','night','experience'));
alter table events add column if not exists tag         text;
alter table events add column if not exists time_label  text;   -- "6:30 – 10:00 AM"
alter table events add column if not exists includes    jsonb not null default '[]'::jsonb;
alter table events add column if not exists deposit_pct int not null default 50 check (deposit_pct between 1 and 100);

alter table event_registrations add column if not exists quantity int not null default 1 check (quantity between 1 and 20);
alter table event_registrations add column if not exists total    numeric(10,2);   -- precio completo; amount = lo pagado
alter table event_registrations add column if not exists code     text;
create unique index if not exists event_registrations_code_idx on event_registrations (organization_id, code) where code is not null;

-- Aparta lugares sin sobrevender: bloquea la experiencia mientras cuenta. Un pago pendiente sostiene 31 minutos
-- (la sesión de Stripe caduca a los 30).
create or replace function reserve_experience(
  p_org uuid, p_slug text, p_qty int, p_name text, p_email text, p_phone text, p_plan text
) returns table (out_status text, out_id uuid, out_code text, out_total numeric, out_due numeric, out_spots int)
language plpgsql as $$
declare
  ev events%rowtype;
  taken int;
  v_total numeric(10,2);
  v_due numeric(10,2);
  v_code text := 'GC-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
  v_id uuid;
begin
  select * into ev from events e where e.organization_id = p_org and e.slug = p_slug and e.kind = 'experience' for update;
  if not found or not ev.is_open or ev.event_date < now() then
    return query select 'closed', null::uuid, null::text, null::numeric, null::numeric, 0; return;
  end if;

  select coalesce(sum(r.quantity), 0) into taken from event_registrations r
   where r.event_id = ev.id and (r.status = 'paid' or (r.status = 'pending' and r.created_at > now() - interval '31 minutes'));
  if p_qty < 1 or p_qty > 8 or (ev.capacity is not null and taken + p_qty > ev.capacity) then
    return query select 'full', null::uuid, null::text, null::numeric, null::numeric, greatest(coalesce(ev.capacity, 0) - taken, 0); return;
  end if;

  v_total := ev.price * p_qty;
  v_due := case when p_plan = 'deposit' then round(v_total * ev.deposit_pct / 100, 2) else v_total end;
  insert into event_registrations (event_id, organization_id, full_name, email, phone, quantity, total, amount, code, package_name)
  values (ev.id, p_org, p_name, p_email, p_phone, p_qty, v_total, v_due, v_code,
          p_qty || case when p_qty = 1 then ' lugar' else ' lugares' end || case when v_due < v_total then ' · apartado' else '' end)
  returning id into v_id;

  return query select 'ok', v_id, v_code, v_total, v_due, case when ev.capacity is null then null else ev.capacity - taken - p_qty end;
end $$;

revoke all on function reserve_experience(uuid, text, int, text, text, text, text) from public, anon, authenticated;

-- Experiencias: lugares vendidos por otros medios, fecha límite del saldo, indicaciones y cobro del saldo en línea.
alter table events add column if not exists external_seats   int not null default 0 check (external_seats >= 0);
alter table events add column if not exists balance_due_date date;   -- último día para liquidar; desde ese día ya no se aparta
alter table events add column if not exists notes            text;   -- qué llevar, dress code
alter table event_registrations add column if not exists balance_session_id text;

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

  select ev.external_seats + coalesce(sum(r.quantity), 0) into taken from event_registrations r
   where r.event_id = ev.id and (r.status = 'paid' or (r.status = 'pending' and r.created_at > now() - interval '31 minutes'));
  if p_qty < 1 or p_qty > 8 or (ev.capacity is not null and taken + p_qty > ev.capacity) then
    return query select 'full', null::uuid, null::text, null::numeric, null::numeric, greatest(coalesce(ev.capacity, 0) - taken, 0); return;
  end if;

  v_total := ev.price * p_qty;
  v_due := case when p_plan = 'deposit' and (ev.balance_due_date is null or (now() at time zone 'America/Mazatlan')::date < ev.balance_due_date)
                then round(v_total * ev.deposit_pct / 100, 2) else v_total end;
  insert into event_registrations (event_id, organization_id, full_name, email, phone, quantity, total, amount, code, package_name)
  values (ev.id, p_org, p_name, p_email, p_phone, p_qty, v_total, v_due, v_code,
          p_qty || case when p_qty = 1 then ' lugar' else ' lugares' end || case when v_due < v_total then ' · apartado' else '' end)
  returning id into v_id;

  return query select 'ok', v_id, v_code, v_total, v_due, case when ev.capacity is null then null else ev.capacity - taken - p_qty end;
end $$;

revoke all on function reserve_experience(uuid, text, int, text, text, text, text) from public, anon, authenticated;

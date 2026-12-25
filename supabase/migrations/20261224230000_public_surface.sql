-- AgendaGo: close the anonymous surface.
-- Before: anon could enumerate every company (owner name, WhatsApp, plan,
-- paid_until), every service/schedule/block, and INSERT bookings/support
-- directly via PostgREST with no rate limit.
-- After: anon reads one exact slug through public_booking_page() and writes
-- only through the rate-limited /api/public-action server endpoint.
-- Also: requesting a payment no longer mutates the company's plan before
-- the Master confirms the Pix (plan changes apply on approval only).
begin;

drop policy if exists companies_public_read on public.companies;
drop policy if exists companies_owner_insert on public.companies;
drop policy if exists services_public_read on public.services;
drop policy if exists bookings_public_schedule on public.bookings;
drop policy if exists bookings_public_create on public.bookings;
drop policy if exists blocks_public_read on public.blocks;
drop policy if exists support_public_insert on public.support_requests;
revoke all on public.companies, public.services, public.bookings,
  public.blocks, public.support_requests from anon;

create or replace function public.public_booking_page(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare c public.companies%rowtype; v_active boolean;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9]{2,60}$' then return null; end if;
  select * into c from public.companies where slug = p_slug;
  if not found then return null; end if;
  v_active := c.status = 'active' and (c.paid_until is null or c.paid_until >= current_date);
  return jsonb_build_object(
    'company', jsonb_build_object(
      'slug', c.slug, 'name', c.name, 'segment', c.segment,
      'whatsapp', c.whatsapp, 'status', c.status, 'paid_until', c.paid_until),
    'services', case when v_active then coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'duration_min', s.duration_min, 'price', s.price) order by s.name)
      from public.services s where s.company_slug = c.slug and s.active), '[]'::jsonb) else '[]'::jsonb end,
    'bookings', case when v_active then coalesce((
      select jsonb_agg(jsonb_build_object('booking_date', b.booking_date, 'booking_time', b.booking_time, 'service_name', b.service_name))
      from public.bookings b
      where b.company_slug = c.slug and b.status <> 'cancelled'
        and b.booking_date between current_date and current_date + 90), '[]'::jsonb) else '[]'::jsonb end,
    'blocks', case when v_active then coalesce((
      select jsonb_agg(jsonb_build_object('block_date', bl.block_date, 'start_time', bl.start_time, 'end_time', bl.end_time, 'weekly', bl.weekly))
      from public.blocks bl where bl.company_slug = c.slug), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;
revoke all on function public.public_booking_page(text) from public;
grant execute on function public.public_booking_page(text) to anon, authenticated;

-- Payment request: record/replace the pending payment only. The company's
-- plan_months/plan_value/status change exclusively in Master approval.
create or replace function public.request_agendago_payment(
  p_owner_user_id uuid, p_plan_months integer, p_plan_value numeric
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_slug text;
begin
  if not ((p_plan_months=1 and p_plan_value=15)
       or (p_plan_months=3 and p_plan_value=39)
       or (p_plan_months=12 and p_plan_value=149)) then
    raise exception 'Plano inválido' using errcode='22023';
  end if;
  select slug into v_slug from public.companies where owner_user_id = p_owner_user_id;
  if v_slug is null then
    raise exception 'Empresa não encontrada' using errcode='P0002';
  end if;
  delete from public.payments where company_slug = v_slug and status = 'pending';
  insert into public.payments(company_slug, plan_months, amount, status)
  values (v_slug, p_plan_months, p_plan_value, 'pending');
  return jsonb_build_object('company_slug', v_slug, 'plan_months', p_plan_months, 'amount', p_plan_value);
end;
$$;
revoke all on function public.request_agendago_payment(uuid,integer,numeric) from public, anon, authenticated;
grant execute on function public.request_agendago_payment(uuid,integer,numeric) to service_role;

-- Input constraints for new rows (NOT VALID: legacy rows never block deploy).
do $$
begin
  if not exists (select 1 from pg_constraint where conname='companies_whatsapp_digits') then
    alter table public.companies add constraint companies_whatsapp_digits
      check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='services_sane') then
    alter table public.services add constraint services_sane
      check (length(trim(name)) between 2 and 80
        and duration_min between 15 and 480
        and (price is null or (price >= 0 and price <= 1000000))) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='bookings_sane') then
    alter table public.bookings add constraint bookings_sane
      check (length(trim(coalesce(client_name,''))) between 2 and 120
        and coalesce(client_whatsapp,'') ~ '^[0-9]{10,13}$'
        and coalesce(booking_time,'') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        and (code is null or code ~ '^[0-9A-F]{8}([0-9A-F]{4})?$')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='blocks_times_sane') then
    alter table public.blocks add constraint blocks_times_sane
      check ((start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
        and (end_time is null or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')) not valid;
  end if;
end $$;

commit;

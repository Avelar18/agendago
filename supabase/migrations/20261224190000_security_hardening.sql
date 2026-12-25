-- AgendaGo: Supabase Auth, tenant isolation and narrowly scoped public booking access.
-- Apply only after deploying the matching frontend/API changes.

begin;

alter table public.companies
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;
create index if not exists companies_owner_user_id_idx on public.companies(owner_user_id);
create unique index if not exists companies_one_per_owner_idx
  on public.companies(owner_user_id) where owner_user_id is not null;

do $$
declare t text;
begin
  foreach t in array array[
    'companies','services','bookings','signups','support_requests',
    'financial_entries','lojistas','blocks','plans','payments','settings','reminders'
  ] loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('drop policy if exists pilot_all on public.%I', t);
      execute format('revoke all on table public.%I from anon, authenticated', t);
      execute format('grant all on table public.%I to service_role', t);
      execute format('alter table public.%I enable row level security', t);
      execute format('alter table public.%I force row level security', t);
    end if;
  end loop;
end $$;

-- Companies: public booking pages can read only non-sensitive display columns.
grant select (id,slug,name,segment,owner_name,whatsapp,plan_months,plan_value,status,paid_until,created_at)
  on public.companies to anon;
grant select on public.companies to authenticated;
grant update (name,whatsapp,segment) on public.companies to authenticated;
drop policy if exists companies_public_read on public.companies;
create policy companies_public_read on public.companies
  for select to anon using (status in ('active','pending','suspended'));
drop policy if exists companies_owner_read on public.companies;
create policy companies_owner_read on public.companies
  for select to authenticated using (owner_user_id = (select auth.uid()));
drop policy if exists companies_owner_insert on public.companies;
create policy companies_owner_insert on public.companies
  for insert to authenticated with check (owner_user_id = (select auth.uid()));
drop policy if exists companies_owner_update on public.companies;
create policy companies_owner_update on public.companies
  for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

-- Services: public can see active services; only the tenant owner can manage them.
grant select (id,company_slug,name,duration_min,price,active) on public.services to anon;
grant select, insert, update, delete on public.services to authenticated;
drop policy if exists services_public_read on public.services;
create policy services_public_read on public.services
  for select to anon using (active and exists (
    select 1 from public.companies c where c.slug=services.company_slug and c.status='active'
  ));
drop policy if exists services_owner_all on public.services;
create policy services_owner_all on public.services
  for all to authenticated
  using (exists (select 1 from public.companies c where c.slug=services.company_slug and c.owner_user_id=(select auth.uid())))
  with check (exists (select 1 from public.companies c where c.slug=services.company_slug and c.owner_user_id=(select auth.uid())));

-- Public schedule visibility is limited to fields that do not identify the customer.
grant select (company_slug,service_name,booking_date,booking_time,status) on public.bookings to anon;
grant insert (company_slug,service_name,client_name,client_whatsapp,booking_date,booking_time,status,code)
  on public.bookings to anon;
grant select, insert, update, delete on public.bookings to authenticated;
drop policy if exists bookings_public_schedule on public.bookings;
create policy bookings_public_schedule on public.bookings
  for select to anon using (exists (
    select 1 from public.companies c where c.slug=bookings.company_slug and c.status='active'
  ));
drop policy if exists bookings_public_create on public.bookings;
create policy bookings_public_create on public.bookings
  for insert to anon with check (
    status='confirmed'
    and length(trim(client_name)) between 2 and 120
    and client_whatsapp ~ '^[0-9]{10,13}$'
    and booking_date >= current_date
    and code ~ '^[0-9A-F]{8}$'
    and exists (select 1 from public.companies c where c.slug=bookings.company_slug and c.status='active')
    and exists (select 1 from public.services s where s.company_slug=bookings.company_slug and s.name=bookings.service_name and s.active=true)
  );
drop policy if exists bookings_owner_all on public.bookings;
create policy bookings_owner_all on public.bookings
  for all to authenticated
  using (exists (select 1 from public.companies c where c.slug=bookings.company_slug and c.owner_user_id=(select auth.uid())))
  with check (exists (select 1 from public.companies c where c.slug=bookings.company_slug and c.owner_user_id=(select auth.uid())));

-- Blocks expose only availability data to anonymous booking pages.
grant select (company_slug,block_date,start_time,end_time,weekly) on public.blocks to anon;
grant select, insert, update, delete on public.blocks to authenticated;
drop policy if exists blocks_public_read on public.blocks;
create policy blocks_public_read on public.blocks
  for select to anon using (exists (
    select 1 from public.companies c where c.slug=blocks.company_slug and c.status='active'
  ));
drop policy if exists blocks_owner_all on public.blocks;
create policy blocks_owner_all on public.blocks
  for all to authenticated
  using (exists (select 1 from public.companies c where c.slug=blocks.company_slug and c.owner_user_id=(select auth.uid())))
  with check (exists (select 1 from public.companies c where c.slug=blocks.company_slug and c.owner_user_id=(select auth.uid())));

-- Support intake is intentionally insert-only from the public site.
grant insert (name,whatsapp,message,protocol) on public.support_requests to anon;
drop policy if exists support_public_insert on public.support_requests;
create policy support_public_insert on public.support_requests
  for insert to anon with check (
    length(trim(name)) between 2 and 120
    and whatsapp ~ '^[0-9+() .-]{8,24}$'
    and length(trim(message)) between 2 and 3000
  );

-- Plans are public read-only. Payments are visible/creatable only by their tenant owner.
grant select on public.plans to anon, authenticated;
drop policy if exists plans_public_read on public.plans;
create policy plans_public_read on public.plans for select to anon using (true);
drop policy if exists plans_auth_read on public.plans;
create policy plans_auth_read on public.plans for select to authenticated using (true);
grant select on public.payments to authenticated;
drop policy if exists payments_owner_read on public.payments;
create policy payments_owner_read on public.payments for select to authenticated
  using (exists (select 1 from public.companies c where c.slug=payments.company_slug and c.owner_user_id=(select auth.uid())));


-- Private operational tables remain server-only.
revoke all on public.lojistas, public.signups, public.financial_entries,
  public.settings, public.reminders from anon, authenticated;

-- Atomic signup operation. The API verifies the caller's Supabase JWT before invoking
-- this SECURITY DEFINER function with the server-only service-role key.
create or replace function public.register_agendago_company(
  p_owner_user_id uuid,
  p_company_name text,
  p_slug text,
  p_segment text,
  p_owner_name text,
  p_whatsapp text,
  p_plan_months integer,
  p_plan_value numeric,
  p_services jsonb,
  p_protocol text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_company public.companies%rowtype;
begin
  if p_owner_user_id is null
    or length(trim(coalesce(p_company_name,''))) not between 2 and 120
    or p_slug !~ '^[a-z0-9]{2,60}$'
    or length(trim(coalesce(p_owner_name,''))) not between 2 and 120
    or p_whatsapp !~ '^[0-9]{10,13}$'
    or p_plan_months not in (1,3,12)
    or p_plan_value not in (15,39,149)
    or jsonb_typeof(p_services) <> 'array'
    or jsonb_array_length(p_services) < 1
    or jsonb_array_length(p_services) > 30 then
    raise exception 'Dados de cadastro inválidos' using errcode='22023';
  end if;
  if exists (select 1 from public.companies where owner_user_id=p_owner_user_id) then
    raise exception 'Esta conta já possui uma empresa cadastrada' using errcode='23505';
  end if;
  if exists (select 1 from public.companies where slug=p_slug) then
    raise exception 'Este endereço já está em uso' using errcode='23505';
  end if;

  insert into public.companies(owner_user_id,slug,name,segment,owner_name,whatsapp,plan_months,plan_value,status)
  values(p_owner_user_id,p_slug,trim(p_company_name),p_segment,trim(p_owner_name),p_whatsapp,p_plan_months,p_plan_value,'pending')
  returning * into v_company;

  insert into public.signups(company_name,slug,segment,owner_name,whatsapp,plan_months,plan_value,services,status,protocol)
  values(trim(p_company_name),p_slug,p_segment,trim(p_owner_name),p_whatsapp,p_plan_months,p_plan_value,p_services,'pending',p_protocol);

  insert into public.services(company_slug,name,duration_min,price,active)
  select p_slug, trim(x->>'name'),
    greatest(15,least(480,coalesce(nullif(x->>'duration_min','')::integer,60))),
    case when coalesce(x->>'price','') ~ '^([0-9]+)([.][0-9]{1,2})?$' then (x->>'price')::numeric else null end,
    true
  from jsonb_array_elements(p_services) x
  where length(trim(coalesce(x->>'name',''))) between 2 and 80;

  if not exists(select 1 from public.services where company_slug=p_slug) then
    raise exception 'Informe ao menos um serviço válido' using errcode='22023';
  end if;
  return jsonb_build_object('company',to_jsonb(v_company),'protocol',p_protocol);
end;
$$;

revoke all on function public.register_agendago_company(uuid,text,text,text,text,text,integer,numeric,jsonb,text) from public, anon, authenticated;
grant execute on function public.register_agendago_company(uuid,text,text,text,text,text,integer,numeric,jsonb,text) to service_role;

-- Plan changes and pending payment creation are atomic and server-authorized.
create or replace function public.request_agendago_payment(
  p_owner_user_id uuid,
  p_plan_months integer,
  p_plan_value numeric
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $
declare v_company public.companies%rowtype;
begin
  if p_plan_months not in (1,3,12)
    or p_plan_value not in (15,39,149)
    or not ((p_plan_months=1 and p_plan_value=15)
      or (p_plan_months=3 and p_plan_value=39)
      or (p_plan_months=12 and p_plan_value=149)) then
    raise exception 'Plano inválido' using errcode='22023';
  end if;
  update public.companies
     set plan_months=p_plan_months, plan_value=p_plan_value
   where owner_user_id=p_owner_user_id
   returning * into v_company;
  if not found then
    raise exception 'Empresa não encontrada' using errcode='P0002';
  end if;
  insert into public.payments(company_slug,plan_months,amount,status)
  values(v_company.slug,p_plan_months,p_plan_value,'pending');
  return jsonb_build_object('company_slug',v_company.slug,'plan_months',p_plan_months,'amount',p_plan_value);
end;
$;
revoke all on function public.request_agendago_payment(uuid,integer,numeric) from public, anon, authenticated;
grant execute on function public.request_agendago_payment(uuid,integer,numeric) to service_role;

commit;

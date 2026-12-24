-- AgendaGo security hardening: tenant ownership and deny-by-default Data API access.
-- IMPORTANT: deploy together with the server-side API migration. The current browser app
-- still performs direct table access and will stop working after this migration until
-- that frontend migration is deployed. Do not apply to production in isolation.

begin;

alter table public.companies
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

create index if not exists companies_owner_user_id_idx
  on public.companies(owner_user_id);

-- Remove the permissive pilot policy from every application table.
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

-- Authenticated tenant owners can access only their own company and its operational data.
grant select, update on public.companies to authenticated;
create policy companies_owner_select on public.companies
  for select to authenticated
  using (owner_user_id = (select auth.uid()));
create policy companies_owner_update on public.companies
  for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

grant select, insert, update, delete on public.services to authenticated;
create policy services_owner_all on public.services
  for all to authenticated
  using (exists (
    select 1 from public.companies c
    where c.slug = services.company_slug
      and c.owner_user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.companies c
    where c.slug = services.company_slug
      and c.owner_user_id = (select auth.uid())
  ));

grant select, insert, update, delete on public.bookings to authenticated;
create policy bookings_owner_all on public.bookings
  for all to authenticated
  using (exists (
    select 1 from public.companies c
    where c.slug = bookings.company_slug
      and c.owner_user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.companies c
    where c.slug = bookings.company_slug
      and c.owner_user_id = (select auth.uid())
  ));

grant select, insert, update, delete on public.blocks to authenticated;
create policy blocks_owner_all on public.blocks
  for all to authenticated
  using (exists (
    select 1 from public.companies c
    where c.slug = blocks.company_slug
      and c.owner_user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.companies c
    where c.slug = blocks.company_slug
      and c.owner_user_id = (select auth.uid())
  ));

grant select on public.plans to authenticated;
create policy plans_authenticated_read on public.plans
  for select to authenticated using (true);

-- These tables contain credentials, billing, platform configuration, or public intake.
-- No direct browser access is granted. They must be accessed through validated server APIs.
revoke all on public.lojistas, public.signups, public.support_requests,
  public.financial_entries, public.payments, public.settings, public.reminders
  from anon, authenticated;

commit;

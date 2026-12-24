-- AgendaGo Supabase schema (rode no SQL Editor)
create extension if not exists pgcrypto;
create table if not exists companies(id uuid primary key default gen_random_uuid(),slug text unique not null,name text not null,segment text,owner_name text,whatsapp text,plan_months int default 1,plan_value numeric default 15,status text default 'pending',paid_until date,created_at timestamptz default now());
create table if not exists services(id uuid primary key default gen_random_uuid(),company_slug text references companies(slug) on delete cascade,name text not null,duration_min int default 60,price numeric,active boolean default true);
create table if not exists bookings(id uuid primary key default gen_random_uuid(),company_slug text not null,service_name text,client_name text,client_whatsapp text,booking_date date,booking_time text,status text default 'confirmed',code text,created_at timestamptz default now(),unique(company_slug,booking_date,booking_time));
create table if not exists signups(id uuid primary key default gen_random_uuid(),company_name text,slug text,segment text,owner_name text,whatsapp text,plan_months int,plan_value numeric,services jsonb,status text default 'pending',protocol text,created_at timestamptz default now());
create table if not exists support_requests(id uuid primary key default gen_random_uuid(),name text,whatsapp text,message text,protocol text,status text default 'open',created_at timestamptz default now());
create table if not exists financial_entries(id uuid primary key default gen_random_uuid(),kind text check(kind in('entrada','saida')),description text,amount numeric not null,company_slug text,created_at timestamptz default now());
alter table companies enable row level security;alter table services enable row level security;alter table bookings enable row level security;alter table signups enable row level security;alter table support_requests enable row level security;alter table financial_entries enable row level security;
-- PILOTO: políticas abertas p/ anon funcionar sem Auth. Antes de escalar, trocar por Supabase Auth + policies por dono.
do $$ declare t text; begin foreach t in array array['companies','services','bookings','signups','support_requests','financial_entries'] loop
 execute format('drop policy if exists pilot_all on %I',t);
 execute format('create policy pilot_all on %I for all to anon,authenticated using(true) with check(true)',t);
end loop; end $$;
-- Completo: principal + Master no MESMO Supabase (Master aprova/suspende/renova -> principal reflete na hora)
create table if not exists lojistas(id uuid primary key default gen_random_uuid(),company_slug text references companies(slug) on delete cascade,username text unique,password_hash text,temporary boolean default true,created_at timestamptz default now());
create table if not exists blocks(id uuid primary key default gen_random_uuid(),company_slug text not null,block_date date,start_time text,end_time text,reason text,weekly boolean default false);
create table if not exists plans(id int primary key,months int,price numeric);insert into plans values(1,1,15),(2,3,39),(3,12,149) on conflict(id) do update set months=excluded.months,price=excluded.price;
create table if not exists payments(id uuid primary key default gen_random_uuid(),company_slug text,plan_months int,amount numeric,status text default 'pending',paid_at timestamptz,created_at timestamptz default now());
create table if not exists settings(key text primary key,value text);
create table if not exists reminders(id uuid primary key default gen_random_uuid(),booking_id uuid references bookings(id) on delete cascade,channel text default 'whatsapp',sent_at timestamptz);
do $$ declare t text; begin foreach t in array array['lojistas','blocks','plans','payments','settings','reminders'] loop
 execute format('alter table %I enable row level security',t);
 execute format('drop policy if exists pilot_all on %I',t);
 execute format('create policy pilot_all on %I for all to anon,authenticated using(true) with check(true)',t);
end loop; end $$;

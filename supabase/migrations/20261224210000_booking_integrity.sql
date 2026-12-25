-- Database-level booking integrity. This complements the browser availability check.
-- It serializes writes per tenant/day and rejects overlaps, including concurrent inserts.
begin;

create or replace function public.agendago_guard_booking()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_duration integer;
  v_start time;
  v_end time;
  v_conflict boolean;
begin
  if new.status = 'cancelled' then
    return new;
  end if;

  if new.company_slug is null or new.booking_date is null
     or new.booking_time is null or new.service_name is null then
    raise exception 'Dados do agendamento incompletos' using errcode = '22023';
  end if;

  if new.booking_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Horário inválido' using errcode = '22007';
  end if;

  v_start := new.booking_time::time;
  select greatest(15, coalesce((
    select s.duration_min
      from public.services s
     where s.company_slug = new.company_slug
       and s.name = new.service_name
       and s.active = true
     order by s.id
     limit 1
  ), 60)) into v_duration;
  v_end := v_start + make_interval(mins => v_duration);

  if v_end <= v_start then
    raise exception 'Duração do serviço inválida' using errcode = '22007';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(new.company_slug || ':' || new.booking_date::text, 0)
  );

  select exists (
    select 1
      from public.bookings b
      left join lateral (
        select greatest(15, coalesce(s.duration_min, 60)) as duration_min
          from public.services s
         where s.company_slug = b.company_slug
           and s.name = b.service_name
           and s.active = true
         order by s.id
         limit 1
      ) svc on true
     where b.company_slug = new.company_slug
       and b.booking_date = new.booking_date
       and b.status <> 'cancelled'
       and b.id is distinct from new.id
       and (b.booking_time::time,
            b.booking_time::time + make_interval(mins => coalesce(svc.duration_min, 60)))
           overlaps (v_start, v_end)
  ) into v_conflict;

  if v_conflict then
    raise exception 'Horário indisponível: conflito com outro agendamento'
      using errcode = '23P01';
  end if;

  select exists (
    select 1
      from public.blocks bl
     where bl.company_slug = new.company_slug
       and (
         (not coalesce(bl.weekly, false) and bl.block_date = new.booking_date)
         or
         (coalesce(bl.weekly, false)
           and bl.block_date <= new.booking_date
           and extract(dow from bl.block_date) = extract(dow from new.booking_date))
       )
       and (
         bl.start_time is null
         or (
           bl.start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           and coalesce(bl.end_time, '23:59') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           and (bl.start_time::time, coalesce(bl.end_time, '23:59')::time)
             overlaps (v_start, v_end)
         )
       )
  ) into v_conflict;

  if v_conflict then
    raise exception 'Horário bloqueado' using errcode = '23P01';
  end if;

  return new;
end;
$$;

drop trigger if exists agendago_booking_guard on public.bookings;
create trigger agendago_booking_guard
before insert or update of company_slug, service_name, booking_date, booking_time, status
on public.bookings
for each row execute function public.agendago_guard_booking();

create unique index if not exists bookings_code_unique_idx
  on public.bookings(code)
  where code is not null;

commit;

-- PROPUESTA para revisión. Fuera de migraciones automáticas.
-- Ejecutar solamente con autorización independiente y validar los permisos efectivos.
begin;
set local lock_timeout='2s';
create table public.gps_recovery (
  point_id uuid primary key,
  shift_id uuid not null,
  objective_id text not null,
  operator_id text not null,
  account_id uuid not null,
  latitude double precision not null check(latitude between -90 and 90),
  longitude double precision not null check(longitude between -180 and 180),
  accuracy double precision not null check(accuracy>0 and accuracy<'Infinity'::float8),
  captured_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  source text not null check(source in ('pending','legacy_unconfirmed')),
  check (captured_at<=received_at),
  unique (shift_id,operator_id,captured_at,latitude,longitude)
);
create index gps_recovery_shift_time on public.gps_recovery(shift_id,captured_at);
alter table public.gps_recovery enable row level security;
revoke all on public.gps_recovery from public,anon,authenticated,service_role;
grant select,insert on public.gps_recovery to service_role;
commit;

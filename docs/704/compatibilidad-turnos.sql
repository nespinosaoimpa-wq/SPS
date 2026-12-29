-- Solo conteos. Ventana móvil más turnos aún abiertos.
with turnos as (
  select s.id,s.operator_id,s.resource_id,s.objective_id,
    (s.status in ('active','activo') and s.checkout_time is null) as abierto
  from public.guard_shifts s
  where s.checkin_time >= now()-interval '30 days'
     or (s.status in ('active','activo') and s.checkout_time is null)
), personal as (
  select r.id,r.assigned_to,r.status,r.role,r.email,r.current_objective_id,count(*) over (partition by r.assigned_to) as n
  from public.resources r
), candidatos as (
  select t.id as turno,t.abierto,r.id as legajo,t.objective_id=r.current_objective_id as mismo_objetivo,
    r.status,lower(trim(r.role)) as rol,r.n,r.assigned_to,
    u.id is not null and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and nullif(lower(trim(r.email)),'')=lower(trim(u.email)) as cuenta,
    t.operator_id in (r.id,r.assigned_to::text) and
     (t.resource_id is null or t.resource_id in (r.id,r.assigned_to::text)) as formato,
    count(r.id) over (partition by t.id) as cantidad
  from turnos t left join personal r on r.id in (t.resource_id,t.operator_id)
    or r.assigned_to::text in (t.resource_id,t.operator_id)
  left join auth.users u on u.id=r.assigned_to
), control as (
  select *,case
    when cantidad=0 then 'sin_legajo'
    when cantidad>1 then 'ambiguo'
    when assigned_to is null or n<>1 or cuenta is not true then 'revisar_cuenta'
    when status is null or status not in ('active','activo','disponible') then 'estado'
    when rol is null or rol not in ('guardia','vigilador','operador','vigilante','vigilador / encargado','gerente') then 'rol_a_revisar'
    when formato is not true then 'formato_turno'
    when mismo_objetivo is not true then 'otro_objetivo_actual'
    else 'coincide' end as resultado
  from candidatos
)
select resultado,count(distinct turno) as turnos,
 count(distinct legajo) filter(where cantidad=1) as legajos,
 count(distinct turno) filter(where abierto) as abiertos
from control group by resultado order by resultado;

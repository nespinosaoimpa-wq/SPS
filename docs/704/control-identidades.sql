-- Control agregado de solo lectura. No devuelve correos ni identificadores.
with perfiles as (
  select r.id, r.assigned_to, r.current_objective_id, r.current_shift_id,
    lower(trim(r.email)) as correo, r.status, lower(trim(r.role)) as rol,
    count(*) over (partition by r.assigned_to) as coincidencias
  from public.resources r
), estado as (
  select case when p.rol='gerente' then 'gerencia'
      when p.rol in ('guardia','vigilador','operador','vigilante','vigilador / encargado') then 'operativo'
      else 'otros' end as grupo,
    p.current_shift_id is not null as turno,
    p.assigned_to is null as sin_cuenta,
    coalesce(p.coincidencias=1 and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and p.correo<>'' and p.correo=lower(trim(u.email))
      and p.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) as vinculo
  from perfiles p left join auth.users u on u.id=p.assigned_to
  where p.status in ('active','activo','disponible')
    and (p.current_objective_id is not null or p.rol='gerente')
)
select grupo,count(*) as total,count(*) filter(where vinculo) as vinculados,
  count(*) filter(where sin_cuenta) as sin_cuenta,
  count(*) filter(where not sin_cuenta and not vinculo) as revisar,
  count(*) filter(where turno) as con_referencia_turno,
  count(*) filter(where turno and vinculo) as con_turno_y_vinculo
from estado group by grupo order by grupo;

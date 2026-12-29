-- Solo lectura. Comparar con el corte previo autorizado. Requiere acceso al catálogo.
-- Verificar que estén presentes las cuatro combinaciones de tabla y rol.
select c.relname as tabla,r.rolname as rol,
array_agg(a.privilege_type order by a.privilege_type) as directos,
bool_and(a.grantor=c.relowner and not a.is_grantable) as concesion_simple,
has_table_privilege(r.oid,c.oid,'TRUNCATE') as truncar,
has_table_privilege(r.oid,c.oid,'TRIGGER') as triggers,
has_table_privilege(r.oid,c.oid,'REFERENCES') as referencias,
has_table_privilege(r.oid,c.oid,'SELECT') as lectura,
has_table_privilege(r.oid,c.oid,'INSERT') as alta,
has_table_privilege(r.oid,c.oid,'UPDATE') as cambio,
has_table_privilege(r.oid,c.oid,'DELETE') as baja
from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
where c.relnamespace='public'::regnamespace and c.relname in ('resources','guard_book_entries')
and r.rolname in ('anon','authenticated') group by c.oid,r.oid,r.rolname order by 1,2;

# 704 · Continuidad del ingreso personal

Se conserva la autenticación individual con correo y contraseña. La categoría combinada de vigilancia y encargado se reconoce como operativa únicamente. El perfil indicado en la pantalla no puede otorgar permisos de gestión. Si la autenticación fue satisfactoria pero no se validó el legajo, se indica revisar la vinculación y se cierra esa sesión sin entregar credenciales al navegador.

## Comprobación previa al despliegue

1. Ejecutar control-identidades.sql para medir cobertura del padrón y compatibilidad-turnos.sql para evaluar los últimos 30 días y los turnos que permanezcan abiertos. Ambas consultas son de solo lectura y devuelven conteos. Las cifras por categoría de turnos pueden compartir legajos.
2. Distinguir una asignación actual diferente de un turno histórico de un problema real de cuenta. Revisar individualmente los casos sin vínculo, con más de un legajo o con un rol desconocido. No vincular por coincidencia de nombre o correo ni restablecer claves en bloque.
3. Confirmar el vínculo por una fuente independiente de gerencia. Antes de modificar cualquier dato, volver a verificar identidad, autorización, ausencia de turno activo, estado previo y plan de reversión. Mantener las decisiones y los resultados individuales fuera del repositorio.
4. Validar el acceso en un relevo supervisado, con la contraseña ingresada por su titular. Verificar el objetivo, el rol, el acceso al libro y la salida de sesión sin afectar el turno en curso. Comprobar por separado la cobertura de gerencia.

## Alcance de los ensayos

Se probaron el acceso operativo, el rechazo de privilegios no autorizados y el mensaje para vínculos pendientes con datos ficticios. La compatibilidad de registros no acredita un ingreso real. No se contempla ninguna migración automática de contraseñas ni permisos de la base.

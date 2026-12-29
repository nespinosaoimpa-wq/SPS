# 704 · Autor y hora de registro de novedades

29 de diciembre de 2026 · SPS · dev/704-libro · Base 0a278325

## Qué cambia para el guardia

Después de guardar, el formulario muestra el identificador de la novedad y la hora de registro en Argentina. Si se pierde la respuesta, reintentar en el mismo formulario. El comprobante recupera la hora de la primera escritura confirmada. Si el corte ocurrió antes de guardar, la hora corresponde a la inserción posterior. Para documentar cuándo ocurrió el hecho, consignarlo en el relato.

Este procedimiento actualiza el informe 06 para el formulario del operador. No modifica registros anteriores ni otros medios de carga. El identificador pendiente se pierde al cerrar la pantalla o cambiar de turno.

## Cómo se atribuye el registro

El teléfono envía identificador, objetivo, tipo y contenido. La ruta POST /api/guard-book/submit comprueba la sesión personal con Supabase y busca un único recurso mediante assigned_to. Verifica correo confirmado, coincidencia de correo, estado habilitado y objetivo actual. Si falta el vínculo, el formulario pide revisar la asignación. El PIN compartido por sí solo no alcanza.

La ruta usa los permisos del usuario. Guarda el identificador del recurso como operador y recurso. La base completa created_at mediante su valor predeterminado. Al reintentar, se cotejan identidad, objetivo, tipo, texto y urgencia antes de devolver el comprobante. No se reescribe la novedad.

## Resultado de las pruebas

Pasaron las 21 pruebas de Node, la verificación parcial de TypeScript y el ensayo de gerente y operador en DOM simulado. Se configuró el reloj simulado en 2038 durante el primer envío. La base ficticia registró 29/12/2026 a las 06:10 UTC. Tras perder la respuesta y reintentar, quedó una sola fila y la pantalla mostró las 03:10 de Argentina. También se probaron la baja del recurso, otra asignación, campos de autor u hora enviados por el cliente y datos discordantes.

Para reproducir, ejecutar node --test tests/*.cjs y node scripts/libro-704-ui.cjs con las dependencias de desarrollo. Los ensayos sustituyen la base y la autenticación por datos ficticios.

## Verificaciones pendientes antes de producción

En una base aislada, comprobar assigned_to, operator_id, el valor predeterminado de created_at, la clave UUID, las variables públicas del proyecto y los permisos de lectura e inserción. Validar dos cuentas y objetivos diferentes, cambio de asignación durante el envío, reintentos, hora y autor en el informe de gerencia. Comprobar que las políticas de la base protejan también las escrituras directas y que los operadores no puedan cambiar su propia asignación.

Esta versión identifica el recurso asociado a la cuenta al guardar. No conserva una copia histórica del vínculo con la cuenta, no acredita por sí sola un turno activo y no certifica la hora del hecho. No se modificaron políticas, tablas ni datos de producción.

## Consumo y reversión

Cada intento de envío pasa por una petición a Vercel que verifica la cuenta, consulta el recurso y solicita la escritura a Supabase. El conflicto de clave agrega una lectura puntual. No se incorporan consultas periódicas. Medir invocaciones, duración y bytes por novedad antes de promover. Si falla alguna validación, mantener main intacta y revertir esta revisión en desarrollo.

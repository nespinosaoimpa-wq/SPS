# Control operativo en una única base

Procedimiento para el libro y el personal. No requiere copiar registros ni crear otra base.

1. Registrar la revisión del código, la hora del control y la decisión autorizada. Mantener los resultados detallados en el registro interno de operación.
2. Consultar control-permisos.sql en modo de lectura. Comprobar ambas tablas y ambos roles. Si falta una fila o cambia el origen de un permiso, detener la comparación automática y revisar la concesión efectiva.
3. Revisar por separado las reglas por fila, las operaciones del código en uso y los conteos por rol de las estadísticas existentes. Un recuento de llamadas no identifica a una persona, no prueba un cambio confirmado y no equivale a una factura.
4. Antes de un cambio permanente, preparar la reversión con el estado previo y fijar un tiempo máximo de espera por bloqueos. Aplicar solo el alcance aprobado. No hacer pruebas de escritura con novedades, fichajes ni alarmas reales.
5. Comparar el resultado de la consulta dentro de la transacción y después del cierre. Ante una diferencia no prevista, cancelar la transacción. Tras confirmar, observar errores y operaciones normales de libro, fichaje, alarmas y relevos. Si hay impacto atribuible al cambio, restaurar solo las concesiones retiradas y volver a verificar.
6. Registrar el resultado y las limitaciones. Mantener los controles de acceso por fila y la migración de cuentas como cambios separados. Mantener el desarrollo fuera de main hasta completar las verificaciones.

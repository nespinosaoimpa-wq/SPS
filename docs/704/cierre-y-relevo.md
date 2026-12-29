# Cierre de guardia y relevo · 704
29 de diciembre de 2026 · Desarrollo · Sin despliegue

## Alcance

La salida requiere una sesión personal y un turno compatible con el legajo y el objetivo. El cambio de estado se condiciona a que siga abierto. Si el cierre ya se guardó, el reintento devuelve el resultado anterior y pide verificar el relevo. La salida admite GPS ausente o impreciso y en ese caso deja las coordenadas vacías.

## Inventario y libro

La pantalla distingue una consulta fallida de un inventario vacío. El servidor coteja la lista de elementos del puesto antes de cerrar. Al confirmar el cierre registra las notas en el libro, procesa el inventario y avisa si alguna escritura secundaria falla. Una entrega parcial requiere revisión manual. No se garantiza recuperación automática de notas o elementos.

## Cobertura y horas

En la ficha del objetivo, un turno programado no cuenta como presencia. Al finalizar una guardia no se borra la cobertura de otro operador. La vista se actualiza al recargar los datos. Se unificó el cálculo de intervalos en el detalle y el cierre. Dos salidas de 10 a 10.30 y de 10.15 a 10.45 descuentan 45 minutos en conjunto. Se conserva el umbral técnico de 480 minutos para extras. No se recalcularon registros históricos.

## GPS y consumo

Cada lectura conserva su hora de captura y un identificador para reintentos. La aplicación espera confirmación del mismo punto y espacia los fallos repetidos hasta cinco minutos. Para el mapa se propone una antigüedad máxima de 90 segundos y se evita reemplazar una ubicación más reciente. Se eliminó una consulta a Mapbox cuyo resultado se descartaba. No se midió ahorro. La verificación de cuenta y turno también genera consultas.

## Validación y límites

Ejecutar node --test tests/*.cjs y comprobar TypeScript en los módulos afectados. Simular la superposición de dos guardias, un reintento tras perder la respuesta, un inventario incompleto y registros GPS atrasados. No utilizar turnos reales para estas pruebas.
Antes de integrar se debe validar la consola completa, el acceso efectivo con permisos actuales, la concurrencia en dos equipos, la recuperación de pendientes después del cierre y la persistencia de todos los registros secundarios. La consolidación selecciona por operador, puesto y período. Si hay datos incompletos o se supera el límite de lectura, debe revisarse el recorrido. El aviso de puntos locales permite esperar o cerrar con un recorrido incompleto.

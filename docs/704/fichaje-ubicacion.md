# 704 · Fichaje de entrada y transmisión de ubicación

29 de diciembre de 2026 · Desarrollo · Base 2bde7c08

## Qué cambia

El ingreso al turno exige sesión personal, legajo operativo y coincidencia con el objetivo asignado. El servidor toma la ubicación y el radio del objetivo de la base. El operador puede cancelar la búsqueda del GPS o reintentar. La pantalla utiliza su observador de ubicación y no inicia un rastreador de turno para validar la entrada.

Se propuso una antigüedad máxima de 30 segundos, hasta 5 segundos de adelanto por diferencia de reloj y precisión declarada positiva, inferior a 150 metros y como máximo igual al radio. La distancia medida no puede superar el radio. Una lectura dudosa requiere reintento. Validar estos umbrales en interiores antes de publicar. La ubicación recibida de un teléfono por sí sola no certifica presencia física.

La aceptación de GPS del formulario se recuerda por cuenta y legajo después de confirmar el guardado. El aviso anterior compartido no se reutiliza. El cambio puede solicitar una nueva aceptación. El aviso no se superpone a una salida con turno ya activo. Revisar separadamente las demás pantallas que usan ubicación.

## Turnos y sincronización

Se recupera un turno abierto compatible y se detiene la entrada si hay conflictos. El intento conserva su identificador durante el reintento en la misma pantalla. Si se guardó la entrada pero falla la actualización del legajo o del libro, se indica avisar a supervisión y no repetirla. Las escrituras siguen siendo independientes. Falta verificar concurrencia entre dispositivos y la conciliación de escrituras parciales.

Se mantienen los intervalos del rastreador durante el turno. El envío y la recuperación de puntos comparten un control de concurrencia dentro de la misma aplicación. La cola consulta solo el turno y operador correspondientes. Los puntos pendientes de turnos cerrados permanecen en el dispositivo. Antes de publicar hay que definir su conservación y recuperación histórica sin sobrescribir la posición actual.

## Validación y límites

Pasaron 42 pruebas con node --test tests/*.cjs. Se comprobó el límite con posiciones simuladas a 69,99 y 70,01 metros del centro para un radio de 70 metros, además de datos inválidos, pérdida de señal, mensajes simultáneos y dos titulares del dispositivo. Pasaron TypeScript sobre el conjunto revisado y el ensayo de las pantallas del libro. No se compiló la aplicación completa ni se ensayó el GPS real.

Validar en dispositivos físicos, interiores, batería, pantalla bloqueada y pérdida de señal. Confirmar con gerencia que la cobertura del objetivo se refleje al entrar y salir. Medir invocaciones y bytes por hora para cada proveedor. No se deducen ahorros de las pruebas simuladas. Mantener esta revisión en desarrollo y revertirla si falla la aceptación.

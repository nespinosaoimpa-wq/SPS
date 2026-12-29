# 704 · Reintento de novedades sin duplicados

29 de diciembre de 2026 · SPS · dev/704-libro · Base 3a6ebe14

## Cómo actuar ante un envío sin confirmar

Si el guardia ve «Envío sin confirmar», debe conservar la pantalla y pulsar «Reintentar envío» cuando recupere la señal. El formulario conserva el texto, el tipo de novedad, el identificador y la hora del primer intento. El reintento es manual. Si la duda persiste, revisar el libro con supervisión antes de volver a escribir.

Cerrar el borrador requiere confirmación y no elimina lo que ya se haya guardado en el servidor. Recargar, cerrar la pantalla o relevar al operador puede perder el identificador pendiente. Una novedad escrita de nuevo después de salir se considera independiente.

## Cambio en desarrollo

Se reprodujo la pérdida de la respuesta después de guardar. El formulario anterior generaba dos filas al reintentar. Ahora asigna un UUID por envío y bloquea el doble clic. Cada alta normal requiere una escritura y ninguna lectura adicional de confirmación.

Si el servidor devuelve un conflicto de unicidad, se consulta el registro por identificador, objetivo y operador. Se cotejan identificador, hora, objetivo, operador, recurso, contenido, tipo y urgencia. Si falta el registro, hay diferencias o la lectura está denegada, el formulario mantiene el aviso. No se sobreescribe el original. El horario procede del dispositivo y no constituye una marca horaria certificada del servidor.

## Evidencia de prueba

El ensayo con almacenamiento simulado dejó una sola fila después de perder la respuesta y reintentar. Un envío independiente con texto idéntico agregó una segunda fila incluso con doble clic. Se probaron también caída previa al guardado, diferencias de datos, permisos insuficientes y equivalencia horaria con distintos husos.

Pasaron 18 de 18 pruebas con node --test tests/*.cjs, el ensayo de gerente y operador con node scripts/libro-704-ui.cjs y la comprobación parcial de TypeScript. No se ejecutaron escrituras ni migraciones en producción.

## Condiciones para pasar a main

En una base de prueba independiente, verificar que guard_book_entries.id sea clave primaria UUID, que acepte el valor enviado y que existan las columnas y permisos requeridos. La migración histórica docs/migration_tables.sql define esa clave, pero su definición inicial no incluye operator_id, que ya usa la aplicación. Verificar también que las políticas validen autor y objetivo, y que los disparadores no dupliquen avisos.

Repetir con dos cuentas de prueba y un teléfono. Interrumpir la respuesta tras el guardado y verificar una sola fila, un solo aviso y un solo registro en gerencia. Ensayar por separado cierre de pantalla y cambio de turno. La protección actual se limita al formulario abierto del operador. Si falla, detener la promoción y revertir la revisión en desarrollo.

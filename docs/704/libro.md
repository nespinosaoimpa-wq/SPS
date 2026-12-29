# SPS · Libro de guardia de 704

28 de diciembre de 2026 · Desarrollo aislado · Base SPS main 5224a8dca98d6c08548c873379b71b990135953d

## 1. Diagnóstico de solo lectura

En Vercel, proyecto sigpad-704, Observability → Query → Function Invocations → Total Fast Origin Transfer, suma por Route durante los últimos siete días móviles. Repetir con Outgoing y Count para la misma ventana. Guardar el horario exacto al comparar. El panel redondea.

| Ruta | Total | Salida | Invocaciones |
|---|---:|---:|---:|
| /api/guard-book | 5,04 GB | 5,04 GB | 168 |
| /api/resources/profile | 178 MB | 177 MB | ≈ 1.300 |
| /api/employees | 137 MB | 137 MB | pendiente |
| /api/tracking/update | 7 MB | 842 KB | ≈ 5.100 |

El promedio del libro fue de aproximadamente 30 MB por invocación. No mezclar con el corte contable del 21 al 28 a las 08 UTC. Ese corte registró 5,24 GB de transferencia de origen total del proyecto y USD 2,15 de costo efectivo de transferencia antes de créditos.

Se revisaron columnas y agregados en la base de 704. Sobre hasta 500 perfiles, 120 de 124 tenían avatar con prefijo data y sumaban 14.904.895 bytes. En las 500 entradas más recientes se vinculó el primer identificador disponible entre operator_id y resource_id con resources.id. En 499 coincidencias, repetir el avatar agregaría 72.276.589 bytes. El texto sumó 24.905 bytes. Sin descargar imágenes, nombres o textos. Sin escrituras. La estimación por unión no mide una respuesta HTTP real.

## 2. Corrección compatible

El GET original conserva el arreglo, nombres, rol, objetivos, cuerpo y adjuntos. Se excluye avatar_url de la consulta de perfiles y se devuelve nulo para que se usen iniciales. La respuesta pasa a private, no-store. No se modifican perfiles ni archivos. La rama dev/704-libro desactiva su despliegue automático en vercel.json. No desplegar una copia con las credenciales de 704. El cliente y servidor de SPS tienen conexiones fijas a producción.

Prueba desde la raíz con dependencias instaladas y Node 24. Ejecutar `node --test tests/libro-704.test.cjs`. El ensayo usa 500 entradas ficticias, un avatar sintético y el GET con dependencias simuladas. Compara el mismo arreglo con el avatar repetido y sin él. Resultado en bytes JSON sin comprimir, 72.658.501 frente a 238.001. Se comprueban orden, texto, cantidad y política de caché. El resultado no predice el ahorro de la factura.

## 3. Lectura paginada para ambos perfiles

Primer cambio independiente en [9b30d4e8](https://github.com/nespinosaoimpa-wq/SPS/commit/9b30d4e8a12b046725eb3ba114547cd1b28093ae). Esta segunda etapa se prueba por separado. No se modificaron las tablas ni se migraron las fotos.

- [Servicio de consulta](../../src/app/api/guard-book/feed/route.ts). POST de solo lectura con cuerpo JSON para mantener las búsquedas fuera de la URL. Sesión Supabase verificada, correo confirmado, perfil habilitado y objetivo actual para el operador. Gerencia obtiene el catálogo mínimo y puede pedir informes. La ruta antigua mantiene su contrato y su esquema de acceso previo. Revisar los permisos de los consumidores antiguos antes de retirar esa ruta.
- [Orden y cursores](../../src/lib/book-feed.ts). Selección de columnas por origen, orden descendente por hora e ID con precisión de microsegundos. Clave por tabla e ID. Una página muestra hasta 30 elementos, o 31 si empatan el instante y el ID de dos orígenes en el límite. El GET anterior unificaba por ID solo. Verificar colisiones históricas al comparar.
- [Sincronización](../../src/lib/use-book-feed.tsx). Una suscripción por vista a las dos fuentes. Ante una notificación se consulta el registro por ID y se reemplaza o retira según el filtro vigente. Los nombres se entregan en diccionarios por página. El cambio de filtros cancela solicitudes anteriores. Si se interrumpe el canal, actualizar la vista para conciliar. No se persiste una segunda copia del historial en el navegador.
- [Gerente](../../src/app/gerente/libro/page.tsx) y [operador](../../src/app/operador/libro/page.tsx). Los filtros de objetivo, tipo y fecha se aplican en base. El intervalo civil de Argentina se cierra en la medianoche siguiente, excluida. La búsqueda por texto o nombre procesa cada tramo en el servidor. Continuar si el tramo no tiene coincidencias. Los indicadores corresponden a registros visibles. El gerente ve iniciales en vez de avatares y el audio no se precarga. Las referencias a fotografías y audios de novedades se mantienen.
- CSV e [impresión](../../src/lib/printGuardBook.ts). Recorrer páginas de 100 sin descargar adjuntos. Si falla una página se cancela la salida. El resultado se arma en memoria y no constituye una instantánea transaccional. Acotar por fecha para archivos grandes y conciliar frente a ediciones concurrentes.

## 4. Resultados locales

Pruebas con dobles de Supabase, sin invocar la aplicación de 704. Se ejecutó TypeScript sin emisión en el conjunto de módulos revisados y sus dependencias locales. No se hizo una compilación integral ni un ensayo con usuarios reales.

| Medida de desarrollo | SPS | SIGPAD dev |
|---|---:|---|
| 500 entradas con el mismo avatar sintético repetido | 72.658.501 B | Pendiente |
| 500 entradas con perfil sin avatar | 238.001 B | Pendiente |
| Primera página de 30 con un incidente, imagen y audio por URL | 10.020 B | Pendiente |
| Una actualización por ID con adjuntos por URL | 672 B | Pendiente |
| Informe completo sobre 500 entradas y un incidente | 501 filas | Pendiente |

El escenario inicial es una reconstrucción sintética del formato anterior. No se suman los porcentajes de escenarios diferentes. Para verificar los siete ensayos usar `node --test tests/libro-704.test.cjs`. En un checkout completo registrar además `npx tsc --noEmit` y el build con dependencias del lockfile en entorno aislado. Pruebas cubiertas en [tests/libro-704.test.cjs](../../tests/libro-704.test.cjs).

## 5. Validación antes de publicar

1. Crear un entorno con credenciales exclusivas de prueba. Revisar primero las referencias fijas en los clientes Supabase de SPS. No confiar en cambiar únicamente las variables. Verificar aislamiento antes de abrir la aplicación. No activar notificaciones reales.
2. Probar por separado el primer commit y la rama completa. Usar dos objetivos ficticios, dos operadores y un gerente. Verificar inicio por contraseña, OAuth, PIN y relevo en el mismo teléfono. La segunda etapa no admite un PIN local sin sesión verificada. Resolver esa compatibilidad antes de promoverla. Revisar perfiles duplicados por correo y asignaciones de turno distintas del objetivo actual.
3. Simular 500 entradas y un incidente. Probar inserción, edición, anulación, cambio de filtro rápido, reconexión, dos ventanas, cruce de medianoche, foto y audio. Verificar que la novedad se vea una vez y que el catálogo no se vuelva a pedir por evento. Incluir un adjunto histórico incrustado. Si falla Realtime o no entrega un evento, conciliar con actualización manual.
4. Comparar el historial y los archivos CSV y PDF con las filas de origen por ID, hora, operador, objetivo y contenido. Probar sin resultados y con una página fallida. Medir los bytes de salida, latencia y errores. No publicar si faltan filas, fallan sesiones o se mezclan objetivos.
5. Repetir en SIGPAD dev con el mismo conjunto sintético, ventana, cantidad de sesiones y filtros. Registrar repositorio, SHA, fecha, rol, bytes JSON, bytes de red, invocaciones, consultas a Supabase y resultado. Adaptar el contrato de prueba a SIGPAD, sin copiar credenciales ni datos de SPS.
6. Después de una promoción autorizada, comparar dos ventanas de siete días con igual horario. Separar el GET heredado de /api/guard-book/feed y sumar ambos. Comparar GB totales y bytes por evento, por hora de guardia y por objetivo activo. Revisar también errores, egreso Supabase y demoras. No atribuir mejoras de facturación a un benchmark local.

## 6. Reversión y límites

La rama no se fusionó. Para descartar la prueba basta con no promoverla. Si en el futuro se publica, conservar el identificador del despliegue estable verificado y restaurarlo ante regresión. Conciliar novedades de turnos abiertos. No borrar filas ni restaurar la base para revertir estas lecturas. No se cambió GPS, pánico, Hombre Vivo, sesiones, perfiles ni la escritura de novedades. Queda pendiente evaluar por separado el consumo de perfiles y personal.

## 7. Seguimiento del 29 de diciembre

[Ensayos de perfiles, personal y ambas pantallas del libro](perfiles.md). [Comparación con SIGPAD](https://github.com/nespinosaoimpa-wq/Si.Ge.S/blob/dev/docs/ingenieria/comparacion-libro-704.md). La tabla del apartado 4 corresponde al corte original.

## 8. Validación de sesiones

[Ensayo local de las dos pantallas, PIN y relevo](aislamiento.md). No promover la segunda etapa hasta completar la validación con cuentas de prueba.

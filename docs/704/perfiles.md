# SPS · Perfiles y personal · 29 de diciembre de 2026

Continuación de [la auditoría del libro](libro.md) en dev/704-libro. Base 05c686ec73faa9e0b1aad1cdca247ff1efbd1007. Sin escrituras en producción ni migraciones.

## 1. Cambio por flujo

- La pantalla inicial del operador y su libro piden view=assignment en el perfil. La respuesta incluye la identidad necesaria y los datos de la geocerca. Esta lectura no vincula cuentas ni corrige asignaciones en la base. La caché local se separa de la ficha completa. El fichaje conserva su consulta habitual con foto.
- El selector del objetivo pide únicamente ID, nombre, rol, estado y asignación. Para el mapa de ese objetivo se solicitan además los datos de posición y turno de su personal. Se usan iniciales cuando no hay foto. El directorio completo continúa disponible en Personal.
- La ficha del objetivo deja de repetir avatares por cada turno y novedad. Las lecturas de perfiles, personal y detalle quedan marcadas private, no-store. No se borran fotos ni se cambian legajos.

## 2. Laboratorio y comparación

Ejecutar `node --test tests/libro-704.test.cjs tests/directorio-704.test.cjs`. Nueve pruebas correctas con datos ficticios y dependencias simuladas. Node 24.24.0 y TypeScript 5.9.3. Se comprobó TypeScript con las dependencias de las pantallas afectadas. Sin compilación completa en SPS.

| Respuesta | Bytes JSON |
|---|---:|
| Directorio de 124 perfiles ficticios con avatar | 18.010.023 |
| Selector de los mismos 124 | 21.453 |
| Cuatro asignados con posición | 833 |
| Perfil completo de prueba | 145.409 |
| Asignación de ese perfil | 245 |

Son tamaños sin compresión. La prueba supone fotos incrustadas en los 124 perfiles ficticios. No se presupone que cada invocación real tenga ese tamaño. El consumo de perfiles en la auditoría original fue 178 MB y el de personal 137 MB en siete días.

## 3. Ensayo de pantallas

Ejecutar `node scripts/libro-704-ui.cjs` con esbuild 0.25.12 disponible y las dependencias de React instaladas. El ensayo monta las páginas de gerente y operador en un DOM simulado. Sustituye clientes, sesión, notificaciones y animación. Comprueba primera página, segunda página y reemplazo por ID con una sola petición de actualización por pantalla. Resultado correcto. No comprueba navegación real, diseño, conectividad móvil ni aceptación del PIN.

## 4. Antes de promover

Probar el ingreso normal, PIN y relevo de teléfono en un entorno desconectado de 704 con claves de prueba. Resolver el caso de PIN sin sesión Supabase verificable antes de publicar el lector paginado. Comprobar coincidencia de objetivo, radio y turno. Revisar operadores sin asignación directa, estado del mapa, iniciales, asignación y desvinculación, audios, CSV e impresión. Comparar con la [medición de SIGPAD](https://github.com/nespinosaoimpa-wq/Si.Ge.S/blob/dev/docs/ingenieria/comparacion-libro-704.md). Si hay regresión, revertir el commit en la rama de desarrollo. Mantener main y el despliegue estable de 704 sin cambios.

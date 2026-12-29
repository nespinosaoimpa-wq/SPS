# 704 · Ensayo aislado de sesiones y relevos

29 de diciembre de 2026 · SPS · dev/704-libro · Uso interno

## Alcance

El ensayo ejecuta las dos vistas React, el lector paginado y el servidor de consulta en un proceso local. La base, las sesiones, el transporte de eventos y el DOM están simulados. No requiere cuentas, variables de producción ni el arranque de Next.js. No es una instalación de preproducción completa.

## Reproducción

1. Usar un checkout de la rama en una máquina de prueba con Node 24, las dependencias del proyecto y esbuild 0.25.12 disponible. Mantener las credenciales fuera del proceso.
2. Ejecutar `node --test tests/libro-704.test.cjs tests/directorio-704.test.cjs` desde la raíz. Se esperan nueve pruebas aprobadas.
3. Ejecutar `node scripts/libro-704-ui.cjs`. Se espera SPS_OK. El script rechaza la inclusión de los clientes reales de Supabase, resolución de perfiles y proveedores de la aplicación en el paquete de ensayo. Solo acepta la URL relativa del lector simulado. No usar con datos reales.
4. En un checkout completo comprobar el proyecto con TypeScript y validar la compilación sin exponer credenciales. El control efectuado aquí cubre los módulos revisados.

## Casos ejecutados

| Escenario | Resultado |
|---|---|
| Gerencia con identidad verificada | Carga y segunda página desde el lector |
| Operador del objetivo de prueba | Carga y segunda página dentro de su objetivo |
| Realtime por ID | Sustituye la novedad, sin volver a consultar el listado |
| Sesión local sin token después de ver el libro | Se oculta el historial y se solicita un ingreso verificado |
| Cuenta local distinta de la sesión de Supabase | No se conserva el historial anterior ni se piden nuevas filas |
| Perfil inactivo u objetivo ajeno | El lector rechaza la consulta |

La vista del operador solo habilita el envío después de confirmar la lectura para su sesión y selección. Es una protección de la interfaz. La autorización de escritura en base debe revisarse por separado. No se probaron envíos reales.

## Criterio para publicar

El PIN local por sí solo no genera una sesión de Supabase verificable. El lector necesita una identidad validada, vigente y vinculada al recurso. No promover esta rama hasta resolver el ingreso de los usuarios que trabajan con PIN, probar la renovación y revocación de sesiones y ensayar el relevo en teléfonos reales. Validar que una pérdida de señal no impida comunicar una emergencia por los canales operativos.

Para una prueba integral se necesita una copia con proyecto de Supabase separado, claves exclusivas de prueba, datos sintéticos y notificaciones desconectadas. Revisar todas las referencias fijas de SPS antes de iniciar la aplicación. La rama mantiene los despliegues automáticos desactivados. No hay migración SQL. Para volver al punto previo al ensayo, revertir únicamente el commit de esta etapa en la rama de desarrollo.

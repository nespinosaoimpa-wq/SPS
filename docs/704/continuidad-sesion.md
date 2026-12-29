# 704 · Sesión y relevo en dispositivos compartidos

29 de diciembre de 2026 · Desarrollo · Base df2f0af6

## Criterio de acceso

La pantalla de ingreso con contraseña, la devolución de Google, el control de navegación y la recarga del perfil consultan el rol asociado al legajo verificado. La categoría combinada de vigilancia y encargado conserva acceso operativo. El portal de clientes se trata por separado. El estado guardado en el teléfono no autoriza una pantalla.

El navegador y el servidor utilizan el mecanismo de cookies de Supabase SSR. Al restaurar un turno local deben coincidir el identificador y el correo del titular. Una respuesta tardía no debe reactivar el perfil anterior. El cierre de sesión se limita al dispositivo actual.

## Comprobación

Se ejecutaron 34 pruebas con node --test tests/*.cjs. Se verificaron cambio de perfil, roles, duplicados, marcas antiguas, recarga, redirecciones, cierre y datos incompletos del turno. El ensayo de integración usó el SDK real, cookies en memoria y transporte simulado. Se revisó TypeScript en los archivos seleccionados y se ejecutó el ensayo de las vistas del libro con node scripts/libro-704-ui.cjs.

## Condiciones para publicar

Mantener la revisión en desarrollo. El cambio de almacenamiento puede obligar a ingresar de nuevo. Coordinar cualquier transición fuera de servicio y prever una ventana de soporte. Comprobar que las variables del proyecto correspondan a la instancia prevista, que se preserven las cookies al renovar la sesión y que los roles se protejan también en base de datos. El control de navegación no sustituye la autorización de cada API.

Probar en un teléfono con dos cuentas y sin un turno productivo en curso. Verificar contraseña, Google, recuperación de contraseña, acceso de cliente, reconexión, cierre y relevo. Comparar solicitudes y tiempos antes de publicar. La verificación de sesión y rol en la navegación agrega consultas y no se ha medido el costo real.

Si la prueba falla, detener la publicación y revertir la revisión en la rama de desarrollo. La reversión del código no garantiza recuperar una sesión anterior. No se cambian registros de la base.

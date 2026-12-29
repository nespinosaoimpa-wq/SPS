# 704 · Cuenta personal y recuperación del turno

29 de diciembre de 2026 · Desarrollo · Base 1af3d4ff

## Alcance

El ingreso con contraseña comprueba la cuenta personal y su único legajo vinculado. El rol elegido debe coincidir con el registrado. Una consulta de perfil no crea legajos, cambia credenciales ni modifica el vínculo o el objetivo. La consulta usa la sesión del usuario. Los datos del perfil no se buscan por parecido de nombre ni se recuperan de una copia local antigua.

Inicio y fichaje consultan los turnos de los identificadores de cuenta y recurso asociados. Se descartan los cerrados y las referencias incompatibles. Una referencia explícita permite distinguir el turno correspondiente. Ante más de un candidato sin referencia se omite la recuperación automática. La fecha de entrada proviene del turno guardado. Una programación no equivale a una entrada.

La consulta de asignación omite la fotografía. Las peticiones simultáneas de la misma sesión y vista comparten una lectura. Si cambia la sesión, se descarta el resultado pendiente. Al volver la conexión, inicio y fichaje vuelven a consultar la asignación. No se agregan consultas periódicas.

## Comprobación

Se ejecutaron 27 pruebas con node --test tests/*.cjs y el ensayo de las pantallas del libro con node scripts/libro-704-ui.cjs. Se revisaron los tipos del conjunto modificado y sus dependencias. Se probaron registros ficticios, sesión ausente, vínculo duplicado, correo discordante, cuenta inactiva, selector de rol, respuesta tardía, turnos cerrados, varias asignaciones y programación sin fichaje. No se ejecutó una compilación completa ni se operaron cuentas reales.

## Antes de publicar

Confirmar que cada usuario tenga acceso individual, un legajo vinculado y un rol compatible. Verificar casos de personal con varios puestos, turnos representados solo por el recurso, planificación sin objetivo actual y cambios durante la guardia. Probar recuperación de contraseña, ingreso con Google, salida, geocerca y alertas por separado. Comprobar los permisos de las tablas y la protección de los campos de identidad y rol antes de confiar en esas asignaciones.

Mantener la revisión en desarrollo. Si una cuenta habilitada pierde acceso, resolver la discrepancia antes de promover. Para deshacer los cambios de esta etapa, revertir la revisión en la rama de desarrollo. No se requieren cambios de datos para volver al estado anterior.

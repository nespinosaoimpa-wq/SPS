# 704 · Ingreso, relevo y Hombre Vivo

29 de diciembre de 2026 · SPS · dev/704-libro · Base 4a8bb5a7

**Estado de desarrollo.** Se ensayaron los cambios con identidades y alarmas ficticias. Falta validación en un entorno independiente con dos cuentas de prueba y un teléfono. Mantener producción sin cambios.

## 1. Ingreso y firma de novedades

El formulario recibía la sesión de Supabase pero solo conservaba los datos locales del usuario. Ahora entrega los dos tokens de la sesión personal al cliente de Supabase y compara identificador y correo. Si no logra cerrar la sesión anterior, interrumpe el ingreso. El servidor del libro sigue verificando la identidad y los permisos de lectura.

El PIN compartido conserva el acceso local histórico. Por sí solo no habilita la lectura ni la publicación en el nuevo libro. Antes de migrar, comprobar que cada persona tenga un medio de autenticación individual. No usar una cuenta común para firmar novedades.

## 2. Cambio de turno

Las vistas de gerente y operador se reinician al cambiar de identidad. La del operador también se reinicia al cambiar de turno u objetivo. Esto descarta el borrador sin enviar. Guardar la novedad antes de entregar el dispositivo. El formulario vuelve a comparar la cuenta antes del envío. Falta verificar en la base de prueba que las políticas de escritura validen autor y objetivo.

## 3. Hombre Vivo

Se mantiene el intervalo de tres segundos. Mientras hay una lectura en curso, los avisos de foco, pantalla, temporizador y push se agrupan para una sola revisión posterior si todavía no se encontró una alarma. Al desmontar se cancela la consulta. Se descartan respuestas tardías de la búsqueda del recurso anterior y se elimina la referencia a la columna ausente resources.user_id.

El ensayo de 21 activaciones simultáneas produjo dos lecturas consecutivas. El resultado describe una ráfaga sintética. La frecuencia normal sigue igual. Estas consultas se dirigen a Supabase. Para atribuir gastos a Vercel hay que medir por proveedor y ruta.

## 4. Verificación reproducible

- TypeScript sin errores en el conjunto revisado y sus dependencias. No se compiló la aplicación completa.
- `node --test tests/*.cjs` pasó 14 de 14 pruebas. Incluye PIN, identidad discordante, cancelación, reintento y concurrencia.
- `node scripts/libro-704-ui.cjs` con esbuild y React pasó para ambos perfiles en DOM simulado. Verifica paginación, actualización puntual, bloqueo y descarte del borrador. No ejercita el proveedor real de autenticación.

## 5. Criterios para avanzar

1. En un proyecto de pruebas aislado, ingresar como A, abrir el libro y dejar un borrador. Pasar a B con otro objetivo. Comprobar que no aparezcan el texto ni el historial de A. Repetir con el mismo objetivo y con PIN.
2. Publicar una novedad ficticia y revisar autor, turno, objetivo, hora y aparición única en gerencia. Repetir al perder señal y reconectar. Verificar renovación de sesión y cierre en dispositivo compartido.
3. Probar primer plano, pantalla bloqueada, retorno de red y coincidencia de push con temporizador. Confirmar sonido, recepción, destinatario y respuesta únicos. Revisar también el límite existente de diez alarmas y los criterios por nombre y objetivo.
4. Si se pierde una alerta, aparece un registro ajeno o falla una firma, detener la promoción. Revertir el commit en desarrollo y repetir la matriz. La referencia anterior sigue disponible en GitHub.

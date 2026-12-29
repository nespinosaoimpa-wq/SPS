# 704 · Reconexión del libro de guardia

29 de diciembre de 2026 · SPS · dev/704-libro · Base 2f45b275

## Qué se corrigió

Al volver el canal en vivo, la pantalla podía conservar registros anteriores al corte hasta que llegara otro evento. El ensayo falló en gerencia antes del cambio. Ahora ambas vistas vuelven a consultar la primera página con los filtros vigentes y descartan las respuestas de la lectura anterior. Para ver páginas más antiguas hay que volver a cargarlas.

## Qué ve el operador

Si el dispositivo informa que está sin red, el libro muestra un aviso y deshabilita la publicación. El texto ya escrito permanece en la pantalla durante el corte. Al recuperar la señal hay que revisar y enviar la novedad manualmente. No se guarda una copia permanente del borrador. Cerrar la pantalla o cambiar de turno puede descartarlo.

Si solo falla el canal en vivo, el libro avisa que puede haber datos desactualizados. La lectura por HTTP sigue disponible. Si el canal demora, se permite una consulta de respaldo y se vuelve a consultar cuando llega la suscripción. Si falla la recuperación, se ofrece Reintentar. No hay consultas periódicas nuevas.

## Resultados en desarrollo

1. Gerencia y operador recuperaron la actualización omitida. Dos avisos consecutivos de suscripción tras un corte generaron una sola consulta de página. También se simuló desconexión y retorno de red del navegador.
2. Un error 503 simulado quedó visible. El reintento manual recuperó el contenido y conservó el borrador del mismo turno.
3. Dos identidades ficticias se alternaron en el mismo objetivo. La respuesta tardía del primer usuario se descartó y el segundo recibió su vista sin borrador heredado. Con PIN local o sesión discordante no hubo lecturas adicionales.
4. Pasaron las 14 pruebas de Node, la verificación parcial de TypeScript y el ensayo de las dos pantallas en DOM simulado. Para reproducir, ejecutar node --test tests/*.cjs y node scripts/libro-704-ui.cjs con las dependencias de desarrollo, incluido esbuild.

## Antes de publicar

Repetir en un entorno aislado con dos cuentas individuales, objetivos iguales y distintos, un teléfono y pérdida real de señal. Comprobar que una novedad enviada durante un corte no se duplique al reintentar. La escritura con respuesta incierta queda pendiente de validación. Probar alertas con pantalla bloqueada por separado.

La prueba mide solicitudes simuladas. No mide facturación ni tráfico real. Mantener main sin cambios hasta validar el circuito completo. Si falla la validación, revertir la revisión en desarrollo y repetir los ensayos.

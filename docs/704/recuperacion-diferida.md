# Recepción diferida de GPS

Desactivada por defecto. La propuesta SQL en esta carpeta queda fuera de migraciones. No ejecutar sin autorización específica. No modificar los permisos actuales de las tablas operativas.

## Conservación

Mantener el teléfono, perfil de navegador y origen web originales. Evitar borrar datos o reinstalar. El guardado en el navegador no garantiza permanencia. Un estado local de sincronización anterior sin identificador no prueba recepción. No exportar coordenadas por mensajería.

## Ensayo aislado

1. Ejecutar node --test tests/*.cjs sin conexión a producción. Los casos de recuperación usan datos ficticios y dobles de almacenamiento.
2. Antes de habilitar, validar la propuesta en PostgreSQL aislado, incluido el comportamiento de inserción con conflictos y los permisos. Confirmar que usuarios del navegador no leen ni insertan directamente. Establecer responsables, plazo de conservación y acceso de revisión.
3. Solo en un entorno autorizado configurar GPS_RECOVERY_ENABLED y NEXT_PUBLIC_GPS_RECOVERY en true. La credencial de servicio permanece exclusivamente en servidor. Usar la misma cuenta y teléfono, en Fichaje y fuera de turno. Si falta vinculación o asignación, escalar sin reasignar automáticamente.
4. Enviar manualmente hasta 40 puntos de un turno por solicitud. Ensayar corte después del guardado y antes de recibir respuesta. Verificar identificador, titular, objetivo, hora de captura declarada, recepción del servidor, precisión y origen. Los datos inválidos o sin comprobante permanecen locales. Dos registros con igual instante y posición e identificadores diferentes requieren revisión.
5. Reconciliar por separado con la evidencia disponible. La recepción diferida no acredita presencia ni altera asistencia, recorridos, mapas o liquidaciones. No existe promoción automática. Desactivar el indicador del servidor para detener nuevas recepciones, sin borrar datos.

## Pendientes de integración

Probar el navegador real con colas grandes y dispositivos compartidos. Validar rotación de cuentas, falta de espacio y turnos anteriores con identificadores históricos. Revisar el cliente que sigue en uso antes de cualquier publicación. No desplegar el conjunto de cambios de desarrollo como corrección urgente.

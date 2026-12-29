# 704 · Verificación de vínculos



Se alinearon la lectura, la exportación y el envío. La API comprueba la cuenta personal confirmada, el vínculo único por identificador, el correo y el estado. Conserva las restricciones de rol y objetivo. Esta validación de la aplicación no corrige los permisos directos de la base.

Con datos ficticios, el lector anterior aceptó una coincidencia por correo sin el vínculo requerido. La nueva prueba comprueba que se rechacen vínculos ausentes, discordantes o duplicados, correo distinto y cuenta sin confirmar. Pasaron 22 pruebas de Node, TypeScript parcial y el ensayo en DOM simulado para los dos perfiles.

## Plan para evitar interrupciones

1. Preparar una base aislada con registros ficticios. Inventariar accesos actuales al libro, recursos, mapa, relevos y alertas antes de cambiar políticas. No copiar datos personales ni credenciales de producción.
2. Conciliar las cuentas con supervisión. Priorizar gerencia y el personal próximo a entrar en turno. No vincular automáticamente por nombre o correo. Conservar el historial de cada asignación con fecha de inicio y fin.
3. Probar permisos mínimos en el entorno aislado. Denegar acceso anónimo al libro y a los legajos. Restringir la lectura por objetivo y rol, la inserción por autor y turno, y los cambios de asignación a responsables autorizados. Impedir edición o eliminación directa de novedades y registrar las rectificaciones por separado.
4. Probar dos operadores en objetivos distintos, gerencia, PIN, cuenta desactivada, recuperación de señal y alertas con pantalla bloqueada. Exigir cero registros ajenos, una sola novedad por reintento y acceso correcto durante el relevo. Ensayar la reversión antes de planificar una publicación supervisada.

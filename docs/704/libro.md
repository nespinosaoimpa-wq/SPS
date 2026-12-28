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

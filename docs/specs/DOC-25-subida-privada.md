# DOC-25 — Adjuntar contratos y documentos privados sin cortes

| Campo               | Valor                                          |
| ------------------- | ---------------------------------------------- |
| **Estado**          | IMPLEMENTED                                    |
| **Owner**           | CRM                                            |
| **Ticket**          | DOC-25, incidencia de Joel del 15 de diciembre |
| **Rama / PR**       | fix/documentos-privados                        |
| **Categorías**      | C1, C7, integración, concurrencia              |
| **Riesgo**          | Alto, documentación privada                    |
| **Ruta SDD**        | Reforzada                                      |
| **Última revisión** | 2026-12-15                                     |

## Problema y evidencia

En main b62d18a se reproduce el rechazo operativo por encima de 3 MiB y de HEIC.
La validación legal llega a 10 MiB pero el transporte de la función está limitado.
Falta CONTRATO_GESTION en el selector. No hay trazas que identifiquen la causa de cada intento.

## Resultado esperado

El equipo puede adjuntar documentos de hasta 25 MiB, ver progreso y reintentar sin duplicar registros. Gestión de venta sigue separada de compraventa y de Operaciones.

## Reglas e invariantes

Autorizar inicio y confirmación. Solo el servidor escribe la versión definitiva. Conservar roles, categorías, estados y accesos privados. La clave privilegiada nunca sale del servidor. No guardar datos personales ni enlaces en telemetría.

## Fuera de alcance

Fotos públicas, cambios en el proceso de entrada o publicación, permisos nuevos, documentos históricos, cambios de esquema Prisma y reclasificaciones.

## Decisiones

Conservar la vía actual para archivos pequeños. Para más de 3 MiB usar una subida firmada a una ubicación temporal privada en vez de aumentar el límite HTTP. Conservar HEIC y HEIF originales. No depender de conversores externos.

## Plan técnico

1. Alinear los límites, formatos y controles. Añadir la categoría legal y gestionar errores y recuperación.
2. Firmar una ruta aleatoria ligada al actor, destino y huella. Comprobar el fichero real y pasar por las transacciones y versiones ya existentes. Limpiar temporales.
3. Probar localmente, ejecutar CI y verificar el ajuste aislado del bucket privado en el despliegue autorizado.

### Impacto

- UI en ficha, expediente, operaciones y entregas. Sin cambio de KPIs ni eventos de cliente.
- Storage privado, sin políticas nuevas. Migración aditiva para local y operador acotado a producción con verificación previa y posterior.
- Las claves de operación y unicidad de raíz evitan dobles altas. Si falla la persistencia se compensa el objeto de ese intento. Errores técnicos sin datos personales.
- Solo ADMIN y AGENTE en expediente, ADMIN y ENTREGAS en entregas de venta editables. Operativos conservan sus roles, pausa y destino. No cambia la descarga.

## Criterios de aceptación

- PDF pequeño y grande, HEIC y límites correctos. Rechazar vacíos, tipos incoherentes, destino alterado y exceso.
- El contrato de gestión tiene categoría propia. Errores visibles y control desbloqueado al terminar. No duplicar al repetir.
- La firma no permite leer, reemplazar ni elegir ruta final. Probar Storage privado en CI.

## Verificación

En local pasaron 2096 pruebas unitarias, tipos, lint y compilación con fuentes simuladas. Chrome local no arrancó. Integración y Storage contra Supabase local en CI. Registrar resultados y SHA en PR.

## Rollout, rollback y stop conditions

Autorizado por Joel el 15 de diciembre para rama, PR, fusión tras pruebas, despliegue y ampliación privada a 25 MiB. El operador se activa solo en main y Vercel production con la línea exacta `Apply-Storage: DOC-25` en el mensaje de fusión. Preflight de identidad, privacidad y configuración, y comprobación posterior. Parar ante discrepancias, filtración, pérdida o fallo de CI. Revertir aplicación si falla la subida, mantener lectura de ficheros ya creados y evitar borrar históricos. Comprobar estado del despliegue y probar en entorno aislado. Observar fallos de subida y limpieza sin capturar archivos ni nombres.

## Revisión adversarial

La ruta temporal depende del actor y de los datos validados en servidor. Un cambio de destino o contenido invalida la confirmación. Un cierre de pestaña puede dejar temporales hasta la limpieza diaria. Verificar que la limpieza solo toca el prefijo temporal y los objetos caducados. El límite global del proveedor podría ser inferior al del bucket.

## Cierre

Pendientes PR, CI, despliegue y observación. No afirmar validación de producción con pruebas locales.

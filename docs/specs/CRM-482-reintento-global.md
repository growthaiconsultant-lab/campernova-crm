# CRM-482 — Recuperar la página después de un error global

| Campo               | Valor                                                                           |
| ------------------- | ------------------------------------------------------------------------------- |
| **Estado**          | IMPLEMENTED                                                                     |
| **Owner**           | Engineering                                                                     |
| **Ticket**          | [CAMPERNOVA-CRM-1S](https://ai-marketing-solutions.sentry.io/issues/171390417/) |
| **Rama / PR**       | fix/crm-482-reintento-global                                                    |
| **Categorías**      | C1                                                                              |
| **Riesgo**          | Bajo                                                                            |
| **Ruta SDD**        | Estándar                                                                        |
| **Última revisión** | 2026-12-29                                                                      |

## Problema y evidencia

El 28/12 en producción (c5b61b0), tras [un error de React](https://ai-marketing-solutions.sentry.io/issues/171390420/) durante la navegación entre Captaciones y Vehículos, Sentry registró dos fallos al inicializar el router. Uno ocurrió al pulsar el botón del error global. En Next 14.2.35, AppRouter vacía initialParallelRoutes después del montaje. Al remontar en el mismo documento, fillLazyItemsTillLeafWithHead puede recibir parallelRoutes a null y fallar en get. No se ha reproducido la causa del error inicial.

## Resultado esperado

El usuario puede solicitar un documento nuevo en la URL actual aunque el router no se pueda volver a montar.

## Reglas e invariantes

Conservar la notificación a Sentry y los límites de error por sección. Solo recargar por acción explícita. Avisar de posibles cambios sin guardar.

## Fuera de alcance

Diagnóstico definitivo del error inicial, cambios en Supabase, Next, autenticación, datos o despliegue.

## Decisiones

La recarga del navegador reconstruye el router y mantiene la dirección. El reset de React reutiliza el estado del módulo afectado.

## Plan técnico

1. Comprobar la regresión del botón global con un navegador simulado.
2. Cambiar solo el botón y la explicación del error global.
3. Ejecutar pruebas, tipos y revisión del cambio.

### Impacto

La pantalla global es compartida con la web pública. La recarga pierde el estado local sin guardar. No añade escrituras, permisos, dependencias, migraciones ni telemetría.

## Criterios de aceptación

- [x] El botón solicita una recarga del navegador por pulsación sin llamar al reset del router.
- [x] Mostrar el error conserva la captura en Sentry y no recarga automáticamente.

## Verificación

La prueba de regresión falló antes del cambio y pasó después. Vitest pasó las 2.113 pruebas de 179 archivos. TypeScript sin emisión, ESLint, next lint y control SDD pasaron. next build terminó con 69 páginas estáticas de 69. Las consultas de catálogo a PostgreSQL local sin servicio dieron avisos de Prisma y se usó la vista de reserva. No se validó el catálogo con datos en esa compilación. La prueba simula el navegador y la captura de Sentry. La navegación en producción funcionó antes del cambio, sin reproducir el incidente.

## Rollout, rollback y stop conditions

Revisar el diff y validar en preview antes de publicar con autorización. Detener ante recargas automáticas o pérdida de telemetría. Volver a la versión anterior del componente si aparecen regresiones. Tras publicar, comprobar ambas rutas y revisar CAMPERNOVA-CRM-1S.

## Revisión adversarial

Un error persistente puede repetirse al cargar. La acción es manual para impedir un bucle. No se reenvían acciones de servidor desde el componente.

## Cierre

Validado localmente. Pendientes revisión, CI, despliegue y comprobación en producción.

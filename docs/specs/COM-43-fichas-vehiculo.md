# COM-43 — Identificar el vehículo y reutilizar la ficha en captaciones

| Campo      | Valor                                    |
| ---------- | ---------------------------------------- |
| **Estado** | IMPLEMENTED                              |
| Owner      | Equipo CRM                               |
| Ticket     | COM-43                                   |
| Rama       | fix/com-43-fichas-vehiculo               |
| Ruta       | Reforzada · C1, C2, C3, C5 · riesgo alto |
| Revisión   | 2026-12-21                               |

## Problema y evidencia (A–B)

En main 8368a9a, descartar al vendedor deja intacto el estado del vehículo. COM-30 permite
recuperarlo, pero sigue en el inventario general. CAP-2 crea una ficha al confirmar una llegada
sin vínculo. La conversión protege una captación frente a dos conversiones simultáneas, pero
desconoce las altas manuales independientes. Se desconoce la cantidad de duplicados reales.

## Resultado esperado (C–F)

El equipo ha elegido conservar el historial en Descartados, mostrar matrícula junto al modelo
y permitir seleccionar la ficha manual o decidir expresamente crear una. Se modifica la recepción
de CAP-2 y la visibilidad de COM-30. Fuera de alcance quedan borrar, fusionar, deduplicar históricos,
cambiar publicaciones públicas, contratos, operaciones, métricas o permisos.

## Reglas y plan (G–M)

- Descartado en vendedor o vehículo excluye de las listas comerciales ordinarias y el buscador
  global, incluida la captación vinculada. Conservar la ficha directa, historial y filtros específicos.
- Mostrar la matrícula cuando exista en CRM, sin propagarla a exportaciones o catálogo público.
- ADMIN y AGENTE mediante guard del servidor. Buscar en fichas admitidas con vehículo disponible.
  Sugerir por teléfono o título y permitir búsqueda manual sin seleccionar por defecto.
- Para vincular, bloquear vehículo y vendedor en orden de Entrada, releer elegibilidad, comprobar
  exclusividad y cambiar la captación con escritura condicional. Nota de trazabilidad y, si se
  confirmó la recepción, llegada e inspección dentro de la misma transacción.
- La creación explícita utiliza la conversión existente y conserva valoración y matching.
  Si falla después, reintentar la llegada desde Convertidas. Cancelar no escribe.
- Sin migraciones, cambios de RLS ni dependencias. Proteger consultas obsoletas, mostrar vacío,
  error y estado de guardado y evitar confirmaciones dobles.

## Criterios de aceptación y verificación (N, T)

- [x] Probar descarte en inventario, vendedores y búsqueda, corrección, contacto sin vehículo y matrícula.
- [x] Probar selección, cancelación, creación explícita, reintento, roles, carreras y rollback.
- [x] Pasaron 54 pruebas de integración en PostgreSQL temporal, 10 recorridos de interfaz con
      Chrome y datos simulados, 2103 pruebas unitarias, SDD, TypeScript, lint y compilación Next.
- Registrar en la PR el resultado de CI, vista previa y comprobación de producción.

## Rollout, revisión adversarial y recuperación (O–S)

| Área                | Control y riesgo residual                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| Datos y estados     | No vincular por teléfono automáticamente. Posibles homónimos, distinguir por matrícula y referencia.         |
| Concurrencia        | Exclusividad por captación y vendedor. Las altas manuales independientes pueden seguir duplicándose.         |
| Seguridad y efectos | Sin guardar consultas en trazas. No reescribir datos de cliente ni duplicar llegadas previas.                |
| Operación           | Revisar CI y vista previa antes del squash. Comprobar en producción únicamente lecturas, permisos y diálogo. |

Detener si fallan permisos, historial o exclusividad. Revertir el código ante regresiones,
conservando los vínculos legítimos. Revisar errores de recepción y visibilidad en el despliegue.

## Autorización (U)

`PLAN READY FOR INDEPENDENT REVIEW`. Autorizadas implementación, pruebas, PR y publicación
una vez superados los controles. No se autorizan borrados ni fusiones de registros.

# SEARCH-2 — Encontrar vehículos por sus datos y por propietario

| Campo               | Valor                                |
| ------------------- | ------------------------------------ |
| **Estado**          | IMPLEMENTED                          |
| **Owner**           | Engineering                          |
| **Ticket**          | SEARCH-2, aviso del equipo comercial |
| **Rama / PR**       | `fix/search-2-buscador`              |
| **Categorías**      | C1 · C3 · C5                         |
| **Riesgo**          | Alto por consultas de contacto       |
| **Ruta SDD**        | Reforzada                            |
| **Última revisión** | 2026-12-21                           |

## Problema y evidencia (A–B)

En main e02261b, la barra global compara la consulta completa con cada columna.
El inventario ya separa palabras pero omite al propietario. Es plausible que esto explique
el aviso. Se desconocen la pantalla exacta y los datos de producción.

## Resultado esperado (C–F)

Combinar palabras en cualquier orden, ignorando mayúsculas y tildes. Buscar en la barra global
por contacto, marca, modelo, matrícula, año, bastidor y referencia de ficha. En inventario
añadir la búsqueda por propietario y referencias del vehículo. Cliente del vehículo significa
su vendedor vinculado. Los compradores se encuentran en su propio grupo, sin inferir propiedad
a partir de un interés. Se excluyen notas, documentos, selectores operativos y catálogo público.

## Reglas y plan técnico (G–M)

- Sólo ADMIN y AGENTE tras el guard del servidor. Sin sesión, se mantiene la redirección.
  TALLER, ENTREGAS y MARKETING no consultan. Mismos datos visibles en las sugerencias del CRM.
- Compartir predicados PostgreSQL parametrizados entre inventario y acción global. Mantener
  límites por grupo, destinos de SEARCH-1, compradores consolidados y admisión de inventario.
- Sin cambios de esquema, índices, RLS o datos. Sólo lecturas, sin escritores, concurrencia
  de negocio, efectos externos, analítica ni eventos. Ignorar respuestas antiguas.
- Mostrar ayuda y distinguir fallo recuperable de cero resultados. Conservar teclado y móvil.

## Criterios de aceptación y verificación (N, T)

- [x] Regresión PostgreSQL con datos sintéticos, palabras combinadas, acentos, matrícula,
      referencias, contacto y términos ausentes. Probar también el inventario filtrado.
- [x] Unitarios de autorización, destinos, consultas inválidas y orden de respuestas.
- [x] Revisar diff, SDD, TypeScript, lint, tests y compilación local.

## Rollout, rollback y stop conditions (O–S)

Engineering debe comprobar CI antes de publicar con autorización. Después, verificar navegación
y latencia con una cuenta comercial y otra restringida, y observar errores durante 30 minutos
sin registrar consultas ni contactos. Revertir el cambio de código ante fuga, regresión de
permisos o latencia inaceptable. Este documento registra la evidencia.

### Revisión adversarial y matriz de completitud

| Área                   | Riesgo y mitigación                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| Acceso y dominio       | Verificar denegación previa a la consulta y ausencia de escrituras.                                       |
| Datos y compatibilidad | Tratar comodines literalmente, no devolver alias fusionados ni ampliar inventario.                        |
| Rendimiento            | La normalización puede requerir escaneo. Limitar entradas y resultados globales y medir antes de ampliar. |
| UX y operación         | Verificar error, vacío, destinos y resultados obsoletos. Sin migración ni rollback de datos.              |

## Evidencia local y cierre

- La versión inicial de la prueba de regresión falló en 22 de 26 casos sobre main.
  Las pruebas por marca y modelo independientes sí pasaban. La matrícula exacta devolvía
  el vehículo pero faltaba el vendedor. El inventario omitía las búsquedas por propietario.
- PostgreSQL 17 temporal con migraciones reales. Pasaron 51 casos de búsqueda, inventario,
  paginación y fusión, incluidos los 31 casos finales de búsqueda comercial.
- Pasaron 2100 pruebas unitarias, SDD, TypeScript, lint y `next build` con configuración local.
  No se ejecutaron scripts de operación remota ni la suite de Supabase local.
- Playwright en Chrome local con respuestas simuladas, 3 pruebas de interfaz superadas.
  WebKit queda para CI. No se ha comprobado producción ni el rendimiento con datos reales.

## Autorización (U)

`PLAN READY FOR INDEPENDENT REVIEW`. Alcance autorizado para implementación, pruebas locales,
commit, push de la rama y PR. Sin merge ni despliegue. Siguiente paso, revisar CI y la PR.

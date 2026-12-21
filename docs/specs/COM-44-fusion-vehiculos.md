# COM-44 — Fusionar dos fichas de vehículo conservando su procedencia

| Campo      | Valor                                                |
| ---------- | ---------------------------------------------------- |
| **Estado** | IMPLEMENTED                                          |
| Owner      | Equipo CRM                                           |
| Ticket     | COM-44                                               |
| Rama       | feat/com-44-fusion-vehiculos                         |
| Ruta SDD   | Reforzada · C1, C2, C3, C4, C5, C6, C9 · riesgo alto |
| Revisión   | 2026-12-21                                           |

## Problema y evidencia (A–B)

En main 607a282, COM-43 permite elegir una ficha al recibir una captación. Persisten altas
anteriores independientes. Una misma matrícula o un teléfono compartido son indicios, nunca
una orden de fusionar. Hay expedientes con llegada y orden de inspección en una ficha y fotos,
documentación y datos técnicos en otra. No se conoce de antemano la identidad de cada pareja.

## Resultado esperado (C–F)

Dos fichas elegidas una a una. Comparación previa sin escritura, identificación clara del destino,
acceso a ambos originales y confirmación deliberada. Conservar datos divergentes y trazabilidad,
evitar una segunda unidad en el inventario comercial. Ningún procesamiento masivo ni fusión
automática al buscar, abrir, importar, descartar o desplegar.

## Reglas y plan técnico (G–M)

- Separar permisos para consultar, comparar y confirmar en servidor. Validar identificadores
  y dirección. No fiarse de la vista previa que devuelve el navegador.
- Verificar ambas raíces de vehículo y vendedor en el orden global de Entrada. Releer dentro de
  la transacción y detectar previsualizaciones obsoletas, reintentos, cadenas y carreras inversas.
- No borrar, sobreescribir campos divergentes ni alterar importes, consentimiento, permisos,
  reservas, contratos, versiones documentales o archivos de Storage. No disparar correos, matching,
  publicación, tasación ni una segunda inspección.
- Revisar las restricciones de captura única, inspección activa, vendedor con vehículo único,
  compromisos y publicación. La falta de datos de una ficha no prueba la identidad de su titular.
- Interfaz con selección explícita de principal, revisión de diferencias y operaciones, bloqueos
  explicados, estados vacío, error y envío. Cancelar no escribe. Sin PII en telemetría ni URLs
  de búsqueda.
- Datos de prueba artificiales. No usar identificadores de clientes, copias ni URLs reales.

## Criterios de aceptación y verificación (N, T)

- [x] Permisos e identificadores inválidos se rechazan antes de mutar.
- [x] Comparar, cambiar principal o cancelar no modifica datos.
- [x] El éxito preserva archivos, historial y vínculos y deja una sola ficha en listas y búsqueda.
- [x] Probar bloqueo crítico, concurrencia, obsolescencia, reintento y rollback en PostgreSQL 17.
- [x] Verificar migración desde cero, paridad, RLS, índices, segundo despliegue local y compatibilidad.
- [x] Verificar interfaz, tipos, lint, SDD, tests y compilación local.

## Rollout, revisión adversarial y recuperación (O–S)

| Riesgo                                                   | Medida                                                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Homónimos o flota del mismo titular                      | No elegir candidatos automáticamente. Comparar identificadores y avisar de conflictos.    |
| Dos confirmaciones simultáneas                           | Transacción única y coordinación de ambas parejas de raíces.                              |
| Ficha secundaria con compromiso o entradas incompatibles | Bloquear sin mutaciones y explicar el requisito.                                          |
| Pérdida de datos operativos                              | Mantener relaciones y procedencia. Comprobar recuentos, IDs, fechas y contenido en tests. |
| Cambios externos                                         | Sin escrituras de Storage, portal, correo ni operaciones remotas durante el desarrollo.   |

La migración 20261221170000_vehicle_merge añade dos columnas opcionales, un índice, una
clave externa y protecciones de integridad en una sola transacción con espera de bloqueo
limitada. No contiene cambios de datos de negocio. El operador de producción se activa solo
para esta migración con el marcador exacto en el commit de main. Verifica identidad de proyecto,
historial y checksums antes y después. Sin marcador, las compilaciones normales solo verifican.

Exigir CI verde antes de publicar. Registrar en la PR el alcance de staging, copia previa y
cualquier excepción autorizada. El ensayo aislado sobre PostgreSQL 17 reproduce el esquema
anterior y compara los datos sintéticos tras actualizar con un clon previo. No acredita por sí
mismo la copia de Supabase. Tras desplegar, verificar inventario y comparar en modo lectura.
Detener ante divergencia, fuga de acceso o pérdida de historial. Si no existen fusiones, volver
al código anterior dejando las columnas. Si las hay, bloquear nuevas confirmaciones manteniendo
el filtro y la consulta del historial. No deshacer masivamente ni eliminar la auditoría.

## Autorización (U)

PLAN READY FOR INDEPENDENT REVIEW

El responsable del CRM autorizó el desarrollo, la publicación tras las pruebas y la migración
en producción. Solo ADMIN y AGENTE pueden buscar candidatos, comparar y confirmar desde esta
opción. No se autoriza al equipo de desarrollo a fusionar fichas reales, ni siquiera como prueba.

## Decisiones de producto

El usuario elige la principal. La secundaria se archiva vinculada con autor, fecha y registro de
campos y vínculos trasladados. No encadenar. Completar huecos de identificación, contacto
compatible, ficha técnica y seguimiento. Exigir identificador común del vehículo o un contacto
coincidente con aviso de verificación. No copiar datos de consentimiento, precios, notas públicas
o validaciones. No cambiar la descripción de un anuncio publicado. La captación única y la
inspección de entrada compatible siguen operativas en la principal. Las citas conservan el
enlace al original. Conservar fotos, documentos privados, costes y demás historial en sus
raíces originales, accesibles desde la principal con los permisos habituales. Bloquear ante
identificadores incompatibles, compromisos, doble captación, custodia, inspecciones activas
incompatibles o estado incierto. Las referencias antiguas en el buscador global conducen a la
principal. Descomponer acentos antes de pasar a minúsculas evita perder resultados al comparar
con PostgreSQL configurado con locale C.

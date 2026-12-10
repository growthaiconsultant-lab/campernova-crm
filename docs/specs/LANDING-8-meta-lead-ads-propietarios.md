# LANDING-8 — Recibir propietarios de Meta Lead Ads

| Campo               | Valor                   |
| ------------------- | ----------------------- |
| **Estado**          | IMPLEMENTED             |
| **Owner**           | Campers Nova            |
| **Ticket**          | LANDING-8               |
| **Rama / PR**       | codex/meta-propietarios |
| **Categorías**      | C1, C3, C4, C6, C7      |
| **Riesgo**          | Alto                    |
| **Ruta SDD**        | Reforzada               |
| **Última revisión** | 2026-12-10              |

## Problema y evidencia

El formulario instantáneo «Vende tu camper», ID `29053317371003989`, recibe solicitudes en Meta. Campers Nova entregó una exportación de seis solicitudes previas para conciliar con el CRM e importar las que falten. El reenvío de [Compradores](../operations/meta-lead-ads-buyer.md) usa un contrato distinto. Su clave ya instalada debe autenticar ambos formularios. La landing incorpora el nuevo mensaje comercial de Nira.

## Resultado esperado

Cada envío confirmado aparece en **Vendedores → Solicitudes web**, con origen **Meta Lead Ads · Vende tu camper**. La ficha recoge nombre, teléfono, tipo, modelo, zona, kilómetros y precio esperado. La nota inicial recoge plazo de venta, interés por otro vehículo y respuestas de kilometraje o precio que no se puedan convertir a número.

## Reglas e invariantes

- Los envíos de servidor requieren la clave compartida o la clave de propietarios y el ID del formulario de vendedores. La clave exclusiva de propietarios sigue limitada a vendedores.
- La identidad es el ID de Meta, conservado como cadena dentro del formulario. Confirmar un reintento sin crear otra ficha, aunque cambien las respuestas. Cada ID distinto representa otra solicitud.
- Mantener los datos ausentes vacíos. Registrar fecha de consentimiento solo si el emisor acredita el consentimiento explícito y su fecha. El servidor no representa al propietario en la IP de consentimiento.
- El circuito de admisión existente decide cuándo la solicitud pasa a ser operativa. No se publica stock ni se envían mensajes al propietario desde esta entrada.

## Decisiones e impacto

| Tema           | Resolución                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Destino        | Usar el flujo de admisión de solicitudes entrantes, que ya reúne propietario y vehículo en una ficha.                                                         |
| Datos          | Reutilizar SellerLead, Vehicle, Activity y KpiEvent. Sin cambios de base de datos.                                                                            |
| Seguridad      | Clave de servidor compartida y compatibilidad con la clave de propietarios, validación en la entrada, límite de 16 KiB y errores sin información de contacto. |
| Concurrencia   | Identidad determinista y bloqueo transaccional por solicitud. Cuota independiente de 300 altas por hora bajo bloqueo.                                         |
| Observabilidad | Conteo por origen y KPI con integración Meta. Confirmación HTTP sin datos del contacto.                                                                       |

## Contrato del reenvío e importación

Enviar `POST https://campersnova.com/api/landing/vende-tu-camper` con `Content-Type: application/json` y `Authorization: Bearer <clave compartida del reenvío>`.

| Clave                                                             | Valor                                                                                                                              |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `form_id`                                                         | Cadena `29053317371003989`.                                                                                                        |
| `lead_id`                                                         | ID original de Meta en una cadena de dígitos. Conservarlo también en la importación histórica.                                     |
| `nombre`, `telefono`                                              | Nombre y teléfono del propietario. Teléfono de 9 a 15 dígitos, con prefijo y separadores habituales admitidos.                     |
| `tipo`                                                            | `CAMPER` o `AUTOCARAVANA`.                                                                                                         |
| `zona`, `modelo`, `km`, `precio_esperado`, `cuando`, `busca_otra` | Respuestas como cadenas. Omitir las ausentes. El precio numérico admite punto o espacio para miles, coma decimal y sufijo € o EUR. |
| `gdpr_consent`, `created_time`                                    | Opcionales. Booleano de consentimiento explícito y fecha ISO 8601 de Meta.                                                         |

El emisor debe filtrar por página y por este formulario, normalizar el tipo y esperar `200 {"ok":true}`. Conservar los envíos pendientes ante timeout, 429 o 503 y reintentar con espera progresiva. Revisar 400 por mapeo y 401 por credencial. El ID original permite que la importación histórica y el reenvío coincidan sin duplicar la ficha.

## Criterios de aceptación

- Probar que el receptor admite ambas credenciales, incluso sin clave exclusiva de propietarios, y rechaza el formulario de compradores con la clave compartida.
- Comprobar que la landing actualizada conserva el envío a CRM y Nira, y la medición sujeta al consentimiento vigente.
- Verificar con PostgreSQL el mapeo, la cuota web existente y la carrera de dos emisores con el mismo ID.

## Rollout

- Reutilizar `META_BUYER_INTAKE_KEY`, configurada en el servidor. Mantener `META_SELLER_INTAKE_KEY` si ya la utiliza otro emisor. Ambas se validan con el mínimo de 32 caracteres.
- Habilitar el reenvío y verificar un lead real o una prueba autorizada en la vista de solicitudes. Comparar la confirmación del emisor con la ficha antes de importar los envíos previos.
- Para detener el flujo, pausar la regla de propietarios y retener el pendiente en el emisor. Revertir el cambio si aparece una regresión. Rotar la clave compartida también afecta a compradores.
- Detener el rollout si se pierde el ID original, faltan datos en la ficha o aparecen solicitudes duplicadas.

## Carga de la exportación de noviembre

Se conciliaron los seis contactos de la exportación con las vistas de Vendedores. El lote se carga
mediante una página temporal con autorización de administrador y validación del archivo completo
por SHA-256. Reutiliza la escritura de Meta y conserva su ID exacto, su fecha y sus respuestas.
La fecha del formulario no se toma como prueba de consentimiento. La descripción larga del vehículo
se guarda íntegra en la nota con el modelo abreviado en la ficha.

La acción comprueba los seis IDs tras escribir. Si se interrumpe, repetir el mismo lote; cada
solicitud es transaccional e idempotente por ID. Verificar los seis en Vendedores y retirar la
página temporal una vez finalizada la importación. Los datos del lote se mantienen fuera del repo.

## Cierre

La activación y la entrega real se verifican en el emisor y en producción. La conciliación de la exportación se hace por ID original de Meta y por teléfono para detectar altas manuales antes de importar.

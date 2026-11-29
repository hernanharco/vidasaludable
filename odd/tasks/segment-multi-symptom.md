# Feature: segment-multi-symptom

Objetivo: permitir N síntomas por segmento de video (hoy el esquema permite uno solo),
con disparadores equivalentes en el chat y preservación de lo asignado a mano al re-analizar.

## Specs

- **S1** — El usuario pide: «coloquemos un boton para agregar mas sistoma del segmento» (el formulario de segmento debe permitir agregar más de un síntoma, no solo reemplazar el único).
- **S2** — Semántica elegida, verbatim: «Lista plana: cualquiera de ellos dispara» — «Cada síntoma agregado es un disparador equivalente: el segmento se cita cuando la persona reporta cualquiera de ellos. Sin principal ni jerarquía.»
- **S3** — Semántica elegida, verbatim: «Preservar los síntomas manuales» — «Los síntomas asignados a mano se conservan y el pipeline solo aporta los suyos cuando el segmento no tiene ninguno.»
- **S4** — Se mantiene la regla vigente del formulario, verbatim del UI actual: «Vocabulario del cuestionario de evaluación (no hay texto libre): el segmento se cita en el chat cuando el usuario reporta ese síntoma. Sin selección queda «sin condición» y no se puede aprobar.»
- **S5** — El vocabulario sigue siendo la tabla `assessment_symptoms` (96 filas tras «Tiroides (hipotiroidismo, metabolismo lento)»); no se introduce texto libre ni se inventan síntomas.

## Design (contrato congelado)

**Almacenamiento.** Nueva tabla `video_segment_symptoms(segment_id INTEGER NOT NULL REFERENCES video_segments(id) ON DELETE CASCADE, symptom_id INTEGER NOT NULL REFERENCES assessment_symptoms(id), source TEXT NOT NULL)` con `PRIMARY KEY (segment_id, symptom_id)`. Es la única fuente de verdad de la condición.

`video_segments.condition` y `video_segments.symptom_id` quedan **deprecadas**: se conservan en el DDL (evita un rebuild de tabla en SQLite, que es riesgoso) y se dejan de escribir y de leer. Ningún camino nuevo las toca.

**Migración** (`backend/src/db/migrate.ts`: DDL + `alterStatements` + backfill idempotente, sin drizzle-kit): crear la tabla y hacer backfill de lo existente:
`INSERT INTO video_segment_symptoms (segment_id, symptom_id, source) SELECT id, symptom_id, 'pipeline' FROM video_segments WHERE symptom_id IS NOT NULL` — protegido para no duplicar en re-ejecución (`INSERT OR IGNORE`).

**Wire (API admin y tarjetas públicas).** Cada segmento expone `symptomIds: number[]` (orden estable, el que eligió el humano) y `condition: string | null` derivado = nombres de los síntomas unidos con `" / "`, `null` si no hay ninguno. `symptomId` (singular) desaparece del wire.

Escrituras:
- `POST/PATCH /admin/video-segments` aceptan `symptomIds: number[]`; ids desconocidos → 400 `symptom not found`. La lista enviada **reemplaza** el conjunto anterior y todas sus filas quedan con `source = 'manual'`. `symptomIds: []` deja el segmento sin condición.
- Se conservan `symptomId`/`condition` (texto libre) como camino heredado usado por el pipeline; siguen resolviendo a lo sumo un síntoma y escriben `source = 'pipeline'`.

**Preservación al re-analizar (S3).** `replaceSegments(videoId, rows)` hoy borra todos los segmentos del video y los reinserta. Nuevo comportamiento: antes del swap, leer los síntomas `manual` existentes junto con el rango `[start_s, end_s)` de su segmento; después del swap, para cada asignación manual, adjuntarla al segmento nuevo con **mayor solapamiento** de rango; sin solapamiento, se descarta. Si el segmento destino queda con al menos un síntoma manual, **no** se le agregan los del pipeline (S3 literal); si queda vacío, el pipeline sí aporta el suyo.

**Lectura.** `listEnabledSegmentCards` y `listSegments` derivan `condition` del join (no de la columna). `prompt.ts` no cambia: sigue recibiendo `condition: string | null` y renderiza `tema: A / B`. Con varios síntomas el segmento se cita cuando la persona reporta **cualquiera** (S2) — la selección de segmentos ya no depende del síntoma, así que no hay lógica nueva de disparo.

**UI (S1).** En el formulario: chips con los síntomas elegidos (cada uno con «Quitar») + un `<select>` «Agregar síntoma…» + **botón «Agregar»**. Nunca se permiten duplicados ni ids inventados (el select viene del vocabulario). «Quitar» sobre el último chip deja el segmento sin condición. La tabla lista los chips.

**Copy (S4).** El texto de ayuda deja de afirmar que el segmento «no se puede aprobar» (el backend nunca lo impidió): pasa a decir que no se cita en el chat hasta asignarle un síntoma.

## Tasks

| ID | S# | Qué | Ruta | Commit |
|----|----|-----|------|--------|
| T1 | S2,S3,S5 | Tabla `video_segment_symptoms` en DDL + `schema.ts` + backfill idempotente desde `symptom_id`; comentario de deprecación en `condition`/`symptom_id`. Test: migrar una DB con `symptom_id` produce las filas `source='pipeline'` y re-ejecutar no duplica. | inline (migración = riesgo item 1) | — |
| T2 | S2,S3 | Servicio: `insertSegmentRow`/`createSegment`/`updateSegment` escriben el join; `listSegments`/`listEnabledSegmentCards` derivan `condition`; `replaceSegments` preserva manuales por solapamiento y aplica S3. Tests en `backend/test/video-service.test.ts`. | worker backend | — |
| T3 | S1,S2 | Rutas admin: `symptomIds` en POST/PATCH (validación, reemplazo, source manual) y `toSegmentWire` con `symptomIds` + `condition` derivado. Tests en `backend/test/video-endpoints.test.ts`. | worker backend | — |
| T4 | S3 | Pipeline: escribir el síntoma resuelto como `source='pipeline'`; no aportar los suyos cuando el segmento preserva manuales. Tests en `backend/test/video-pipeline.test.ts`. | worker backend | — |
| T5 | S1,S2,S4 | UI: chips + select + botón «Agregar» + «Quitar», payload `symptomIds`, tabla con chips, copy corregido. Tests en `frontend/test/VideosPage.test.tsx`. | worker frontend | — |
| T6 | — | Cierre: suites completas, `tsc`, doc `docs/` si el contrato del wire se documenta ahí, y review nativa del rango. | inline | — |
| T7 | S2,S3 | **Pendiente por decisión del usuario (no se toca todavía)** — arreglar los hallazgos del verifier: D1 backfill resucita el síntoma legacy en cada boot (`migrate.ts:379-391`), D2 un huérfano aborta el backfill completo dentro de un `catch{}`, D3 el orden de `symptomIds` se invierte al re-analizar (falta `ORDER BY rowid` en el snapshot, `videoService.ts:428-440`). ~60 líneas + 3 tests. | — | — |

## Log

- **L1** — Pedido original del usuario, verbatim: «coloquemos un boton para agregar mas sistoma del segmento» (con captura del formulario «Editar segmento #25»).
- **L2** — Decisión S2, verbatim de la opción elegida: «Lista plana: cualquiera de ellos dispara» / «Cada síntoma agregado es un disparador equivalente: el segmento se cita cuando la persona reporta cualquiera de ellos. Sin principal ni jerarquía.» / «Se cita si la persona marcó cualquiera de los tres. Simple de explicar y de implementar. La tabla muestra los 3 como chips.»
- **L3** — Decisión S3, verbatim de la opción elegida: «Preservar los síntomas manuales» / «Los síntomas asignados a mano se conservan y el pipeline solo aporta los suyos cuando el segmento no tiene ninguno. Más seguro, más lógica y más tests.» Con la advertencia que el usuario aceptó: «Riesgo: el mismo segmento queda con etiquetas de dos fuentes distintas y hay que decidir qué gana.»
- **L4** — Mapa de consumidores (explorer): `replaceSegments` borra y reinserta (`videoService.ts:237-246`) → la preservación de S3 exige el paso de solapamiento; `prompt.ts:513` sólo lee `condition`, así que derivarlo del join mantiene el prompt intacto; no existe ninguna regla en código que impida aprobar un segmento sin condición (sólo copy) → se corrige el copy en vez de inventar la regla.
- **L5** — Verifier independiente (veredicto por spec): S1 PASS, S2 PASS (mecanismo; la selección de segmentos no mira el síntoma, la equivalencia viene del listado plano en `tema:`), S3 PASS en el algoritmo pero **FAIL** en el camino «legacy + edición del admin + reboot», S4 PASS, S5 PASS. Suites: backend 466/466 (×2), frontend 321/321 (×4), `tsc` limpio en ambos. Wire: 37/37 comprobaciones (sin `symptomId`, `symptomIds` en orden, `condition` derivado en admin y público, `[]` limpia, PATCH inválido no deja estado parcial).
- **L6** — Defectos del verifier y decisión del usuario (verbatim): «No tocar nada y anotarlo».
  - **D1 (HIGH, vivo en producción)**: el backfill de cada arranque re-lee `video_segments.symptom_id` (columna que nada limpia) y reinserta ese par como `source='pipeline'`; `INSERT OR IGNORE` no protege porque el conjunto reemplazado ya no tiene ese par. Repro sobre el snapshot real: segmento 23 con legacy `symptom_id=60`, admin lo cambia a `[1]`, un `migrate()` (siguiente boot/deploy) deja `[1,60]` y el `condition` derivado vuelve a nombrar el síntoma eliminado. Afecta a los 35 segmentos con `symptom_id` viejo. El test comprometido sólo cubre el caso «mismo par», por eso no lo detecta.
  - **D2 (MEDIUM, latente)**: un único `symptom_id` huérfano hace fallar el `INSERT … SELECT` completo y deja 0/35 filas migradas, tragado por el `catch {}`. Hoy no hay huérfanos en prod.
  - **D3 (LOW)**: el snapshot de `replaceSegments` no ordena, así que los pares preservados se reescriben por `symptom_id` ascendente y el orden visible (chips y `tema:`) cambia tras cada re-análisis.
  - Observaciones (no defectos del cambio): re-analizar deja los segmentos nuevos en `enabled=0`, así que la preservación conserva las etiquetas pero el segmento deja de citarse hasta re-aprobarlo; y `DELETE /admin/assessment/symptoms/:id` ahora también puede quedar bloqueado por el FK del join (misma forma que el bloqueo preexistente).

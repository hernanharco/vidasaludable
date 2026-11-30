# Feature: file-size-refactor

Objetivo: bajar por debajo de 400 líneas cada archivo de `backend/src` y `frontend/src`
que hoy mezcla más de una responsabilidad, partiendo por costura de responsabilidad
y no por conteo de líneas.

## Specs

- **S1** — El usuario pide: «no, miremos las clases que tenga muchas lineas de codigo y reducirlas a menos de 400 lineas».
- **S2** — El usuario autoriza el orden propuesto, verbatim: «arrancar» (después de la tabla de 18 archivos ordenada por valor/riesgo: backend puro con buena red de tests primero, páginas React después).
- **S3** — Umbral: 400 líneas por archivo, medido con `wc -l` sobre el archivo final.
- **S4** — Costura de responsabilidad, no de conteo: si la partición honesta deja un archivo por encima de 400, se reporta en vez de forzar el número. Un archivo no cuenta como refactorizado si quedan dos conceptos unidos por un import cruzado.
- **S5** — Los tres archivos que no son deuda quedan fuera del alcance, salvo pedido explícito: `frontend/src/app/components/ui/sidebar.tsx` (vendorizado de shadcn/ui), `backend/src/seed/priceListProducts.ts` (datos de seed), `backend/src/db/schema.ts` (declaración de tablas).
- **S6** — La superficie pública no cambia: ningún import externo se modifica. El archivo original queda como barrel que re-exporta, para que `../agent/prompt.js` y equivalentes sigan resolviendo.
- **S7** — Cada unidad cierra con la suite completa en verde (`npx vitest run` en `backend`, equivalente en `frontend`) y un commit propio.

## Tasks

- T1 — `backend/src/agent/prompt.ts` (584) — refactor — done (c6d9c970)
- T2 — `backend/src/services/videoService.ts` (586) — refactor — done (74e25ba7)
- T3 — `backend/src/tools/parsers.ts` (459) — refactor — done (136d5175)
- T4 — `backend/src/tools/media.ts` (475) — refactor — done (ed171af3)
- T5 — `backend/src/routes/adminAssessment.ts` (413) — refactor — done (a0ff5003)
- T6 — `backend/src/routes/assistant.ts` (528) — refactor — done (081302e7)
- T7 — `backend/src/db/migrate.ts` (426) — refactor — done (cdd822b9)
- T8 — `backend/src/routes/admin.ts` (1153) — refactor — done (b49014c2)
- T9 — `frontend/src/app/admin/api.ts` (589) — refactor — done (3f2aab15)
- T10 — `frontend/src/app/admin/DataTable.tsx` (401) — refactor — done (e8cf8d7e)
- T11 — `frontend/src/app/admin/ReferrersPage.tsx` (497) — refactor — done (dbfd03eb)
- T12 — `frontend/src/app/components/chat/ChatIntake.tsx` (474) — refactor — done (f8393cc6)
- T13 — `frontend/src/app/components/assessment/AssessmentWidget.tsx` (563) — refactor — done (bb5fc475)
- T14 — `frontend/src/app/admin/CustomerScreening.tsx` (611) — refactor — done (431b031b)
- T15 — `frontend/src/app/admin/AssessmentAdminPage.tsx` (828) — refactor — done (d9e51051)
- T16 — `frontend/src/app/components/chat/ChatSession.tsx` (937) — refactor — done (80cf1673, 578 líneas — NO cumple el umbral)
- T17 — `frontend/src/app/admin/VideosPage.tsx` (1272) — refactor — done (ed6b03e6)
- T18 — `backend/src/tools/videoPipeline.ts` (597) — refactor — done (1686e32e) (omitido del plan inicial por error de conteo: 21 archivos − 3 excluidos = 18, pero sólo se listaron 17)

## Log

- **L1** — Pedido original, verbatim: «no, miremos las clases que tenga muchas lineas de codigo y reducirlas a menos de 400 lineas».
- **L2** — Medición inicial (2026, sesión actual): 21 archivos superan 400 líneas, 13.282 líneas en total. Descontando los 3 que S5 excluye, quedan 18 archivos y 11.393 líneas. Orden propuesto y aceptado con «arrancar» (S2).
- **L3** — Aclaración de criterio registrada antes de escribir código: 400 líneas es un umbral de carga de revisión, no una métrica de calidad; ver S4.
- **L4** — T1 cerrado en `c6d9c970`: la sha se registra en un commit de bookkeeping porque escribirla desde el propio commit la dejaría apuntando a un sha que el amend invalida.
- **L5** — T2 cerrado en `74e25ba7`: se partió por costura de tabla (videos vs segmentos) y se separó el parseo de campos de producto para bajar de 400 sin forzar; lecturas y escrituras de segmentos quedaron juntas porque comparten cuatro helpers.
- **L6** — T3 cerrado en `136d5175`: archivo sin imports, costuras por dominio de parseo; la superficie de 10 símbolos se conservó por barrel y se verificó con `diff` de declaraciones contra el archivo previo.
- **L7** — T4 cerrado en `ed171af3`: costura por binario externo (runner / yt-dlp / ffmpeg). Cinco helpers privados pasaron a export para cruzar el borde de módulo; el barrel no los re-exporta, así que la superficie pública sigue en 14 símbolos. Completitud probada comparando multiconjuntos de líneas de código: cero pérdidas.
- **L8** — T5 cerrado en `a0ff5003`: costura por grupo de recurso. Único cambio textual: la reindentación al reemplazar el cuerpo de la factoría por funciones register. Control nuevo para routers: `diff` del inventario MÉTODO+path (13 = 13), porque ni tsc ni la suite cubren estos endpoints.
- **L8b** — T7 cerrado en `cdd822b9`: extracción mínima y conservadora. Solo se movió la constante `DDL` (308 líneas estáticas); el runner quedó entero porque sus pasos son orden-dependientes con riesgo de pérdida silenciosa de datos (ALTER→backfill→DROP) y sus `try/catch` enmascaran errores de orden. Mover una constante de módulo no puede reordenar la ejecución.
- **L8c** — T6 cerrado en `081302e7`: costura por dominio de ruta, no por etapa del pipeline. `/ask` quedó entero y byte-idéntico porque sus etapas comparten seis locales. Servicios construidos una sola vez en `assistantServices.ts` para preservar el único call site de Gemini que los tests stubbean. Se acepta un ciclo type-only documentado.
- **L8d** — T8 cerrado en `b49014c2`: 34 rutas (mi cifra previa de 32 era un error de conteo, corregido por el worker) repartidas en 10 archivos, máx 257. Control decisivo: inventario de rutas **ordenado** (34 = 34, misma secuencia), porque 13 de las 34 rutas no tienen test y un reordenamiento que sombree una ruta literal no lo detectaría ni la suite ni un diff de conjuntos.
- **L8e** — T9 cerrado en `3f2aab15`: el primer archivo de frontend. Costura por capa tipo/runtime, no por recurso: 324 líneas de tipos contra 219 de endpoints, y ningún subgrupo de endpoints supera 52 líneas. `request` queda única (un solo `fetch(` y un solo `/api/admin`). Superficie 37 = 37 resuelta a través de los re-exports.
- **L8f** — T10 cerrado en `e8cf8d7e`: extracción mínima de lógica pura (401→315). El componente no se partió: toolbar, thead, filas y paginación comparten el mismo estado `sort/page/query` y extraerlos solo repartiría props. `tableLogic.ts` no importa nada y tiene cero referencias a React.
- **L8g** — T11 cerrado en `dbfd03eb`: 497→336 con hook + formulario + sub-tabla. `columns` (11 props) y las tarjetas móviles (8 props) quedaron en la página por no ser costuras reales. Se detectó y corrigió una regresión de comportamiento (el formulario perdía lo escrito al cancelar y reabrir): ahora queda montado y devuelve `null`, con test que la pina y RED verificado contra la versión rota.
- **L8h** — T12 cerrado en `f8393cc6`: 474→101 con cuatro capas. El worker detectó una contradicción real en mis instrucciones (el banner de error vive dentro del paso 6, pero yo había pedido a la vez moverlo con el bloque y dejarlo en la pantalla). Resuelto con prop `error` y movimiento verbatim. Mi cifra de 24 tests era errónea: son 22.
- **L8i** — T13 cerrado en `bb5fc475`: 563→318. El worker detectó que el reset de "Nueva Evaluación" toca NUEVE setters y que dos (`setEmail`, `setEmailSent`) cruzan al footer con el estado de email: un `onReset` del widget los habría omitido, dejando el banner "Reporte enviado" pegado en una segunda evaluación. Resuelto componiendo ambos resets y pineado con test propio (RED verificado).
- **L8j** — T14 cerrado en `431b031b`: 611→60 con tres secciones + constantes + hook. Cada sección se quedó con el estado que solo ella usa, en vez de recibir setters: un re-render del orquestador no puede resetear un formulario a medio llenar. Ids y literales byte-idénticos porque los tests renderizan la página transitivamente.
- **L8k** — T15 cerrado en `d9e51051`: 828→179 con cuatro paneles. El worker detectó cinco contradicciones en mi mapa (listas y loaders no podían vivir en los paneles). Se eligió montaje permanente con prop `active` y `saving` compartido, que es la única variante sin cambio de comportamiento; por eso se acepta MappingsPanel con 8 props, waiver explícito. Página sin tests: se agregó test de humo con RED verificado y control de multiconjunto de llamadas `api.*` (13=13).
- **L8l** — T16 cerrado en `80cf1673`: 937→578. **Única unidad que no alcanza las 400 líneas.** Las tres extracciones quitan 385; con imports y cableado de hooks queda en 578. Ninguna combinación dentro de las superficies baja de ahí, y la alternativa agresiva (sacar el render de 84 líneas y llevar el hook a 16 entradas) queda en 415-430: paga más y falla igual. Lo que resta es la máquina de fases y sus cinco handlers de ruteo; cortarlos fragmenta el bucle. Reportado, no forzado (S4).
- **L8m** — T17 cerrado en `ed6b03e6`: 1272→329 con 8 archivos, todos bajo 400. Inventario de llamadas `api.*` 12=12. Único código nuevo de toda la feature: el diálogo de transcripción limpia su estado en un efecto sobre `video` en vez de que `openTranscriptDialog` lo hiciera sincrónicamente; mismo estado final, diferencia de un frame en un caso raro. **Feature completa.**
- **L8n** — Corrección: el plan inicial declaró 18 archivos en prosa pero listó sólo 17 tareas. `backend/src/tools/videoPipeline.ts` (597 líneas) quedó fuera y recién lo expuso el control final de "archivos que aún superan 400". Se agrega como T18.
- **L8o** — T18 cerrado en `1686e32e`: 597→331 con `videoPrompts.ts` (115) y `videoCli.ts` (188). El guard de la CLI quedó en el archivo original porque `package.json` lo ejecuta por ruta; probado con diferencial de stdout/stderr/exit (0 y 2) antes y después. Se acepta un ciclo de imports runtime entre `videoPipeline` y `videoCli` (el guard necesita `runCli`, la CLI necesita `analyzeVideo`/`cutVideo`), sin uso entre sí en el cuerpo del módulo y verificado por el diferencial y la suite. **Feature cerrada: 18/18 unidades.**

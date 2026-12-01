# Landing de tres pilares: salud preventiva, cabello y cuidado de la piel

Rediseño de la landing pública (`/`) para dejar de comunicar solo salud y pasar a tres frentes con el mismo peso: salud preventiva, cabello y cuidado de la piel.

## Specs

S1 — Pedido original (textual): "creo que la landing page de https://vidasaludable.rincom.es/ con los cambios que se han hecho y a informacion que se ha ido cargando, la pagina debemos cambiarla porque asi como la tenemos solo se enfoca en la parte de salud y ahora en cuidado personal en donde se tiene salud preventiva, cabello y cuidado de la piel."

S2 — Estructura elegida (textual): "Tres pilares parejos — Hero nuevo + una sección por pilar, los tres con el mismo peso visual y narrativo."

S3 — Origen del contenido (textual): "Del catálogo que ya está en el repo — Reviso servicios/productos cargados en backend y armo el borrador con eso real."

S4 — Identidad visual (textual): "Rediseñar el look — Propuesta visual nueva desde cero."

S5 — Punto de entrada al chat del agente dentro de la sección de los tres frentes (textual): "debemos de colocar el chat con el agente con el bot importantisimo"

S6 — Landing del artboard 01 (textual): "Reemplazar por la 01 tal como está" — la landing implementada pasa a ser el artboard 01: sin navbar, sin índice en el hero y sin la sección de los tres frentes. El catálogo deja de aparecer en la home.

S7 — Paleta de la landing (textual): "Pasar la landing al look crema + verde del artboard" — fondo crema, texto ink y accent verde, en lugar de la superficie oscura con naranja.

## Tasks

| ID | Spec | Route | Task | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S3 | explore | Mapear catálogo real (salud, cabello, piel) y landing actual | 98031b63 |
| T2 | S4 | inline | Sincronizar sistema de diseño y fijar identidad de los tres pilares | 98031b63 |
| T3 | S2, S4 | inline | Escritura de las 3 direcciones de diseño en `design/landing-pilares/` | 98031b63 |
| T4 | S2, S4 | inline | Apertura del canvas y elección de dirección por el usuario | 98031b63 |
| T5 | S1, S2 | inline | Hero nuevo de tres pilares | 71591ab5 |
| T6 | S2, S3 | inline | Sección Salud preventiva con contenido real del catálogo | 04ee6c93 |
| T7 | S2, S3 | inline | Sección Cabello con contenido real del catálogo | 04ee6c93 |
| T8 | S2, S3 | bloqueada | Sección Cuidado de la piel: estructura y estado honesto listos, contenido pendiente de la carga de productos (L9) | 04ee6c93 (parcial) |
| T9 | S1, S2 | inline | Navbar, Booking y Footer alineados al relato de tres pilares | 71591ab5, f455e8d1 |
| T10 | S1-S4 | inline | Verificación: typecheck, tests, build y responsive | — |
| T11 | S1-S4 | inline | Commits por unidad de trabajo en rama de feature | f455e8d1 |
| T13 | S5 | worker | Punto de entrada al chat del agente dentro de la sección de los tres frentes | 147692f0 |
| T14 | S6 | inline | Implementar el artboard 01: hero a una columna, sección de método, sin navbar ni tríptico | 69235aa6 |
| T15 | S7 | inline | Pasar la landing a la paleta clara del artboard, renombrando tokens por rol | — |

## Log

- L1 (pedido original, textual): "creo que la landing page de https://vidasaludable.rincom.es/ con los cambios que se han hecho y a informacion que se ha ido cargando, la pagina debemos cambiarla porque asi como la tenemos solo se enfoca en la parte de salud y ahora en cuidado personal en donde se tiene salud preventiva, cabello y cuidado de la piel."
- L2 (decisión, textual): "Tres pilares parejos — Hero nuevo + una sección por pilar, los tres con el mismo peso visual y narrativo."
- L3 (decisión, textual): "Del catálogo que ya está en el repo — Reviso servicios/productos cargados en backend y armo el borrador con eso real."
- L4 (decisión, textual): "Rediseñar el look — Propuesta visual nueva desde cero."
- L5 (evidencia, explorer): el catálogo real tiene 16 productos insertados, todos de `Complementos alimenticios`; la única fila de cabello/piel insertada es `Nutrilite™ Biotina C Plus` (ref 100305, 24,04 €, categoría `Complementos alimenticios — Cabello y piel`, `backend/src/seed/curatedProducts.ts:36-40`). Las 6 filas de `Belleza interior` existen en `backend/src/seed/priceListProducts.ts:393-444` pero **no están insertadas** (`complete: false`, `backend/src/seed/seedProducts.ts:50-93`). No hay tabla de servicios: los tres servicios del landing son copy hardcodeado (`frontend/src/app/components/Services.tsx:7-26`). Precios en EUR, lista abril 2026.
- L6 (evidencia, explorer): datos de contacto del landing actual son de plantilla: `+1 (555) 123-4567` y `consultas@saludpreventiva.com` (`frontend/src/app/components/Footer.tsx:49,53`); la marca visible es "Salud Preventiva" (`Navbar.tsx:37`, `Footer.tsx:13`). Los artboards usan "Vida Saludable" (nombre del dominio) y no repiten el teléfono ni el email de plantilla.
- L7 (decisión, agente): dirección de diseño en `design/landing-pilares/` con tres artboards (tríptico editorial, ruta de cuidado, tres escaparates). Los tres dan igual peso a los tres frentes; la elección queda pendiente del usuario.
- L8 (decisión, textual): "02 · Ruta de cuidado" — es la dirección que se implementa en el código.
- L9 (decisión, textual): "Esperar tu carga de productos" — no se siembra `Belleza interior` ni se inventa contenido de piel; la estación 03 queda a la espera de la carga en el catálogo.
- L10 (decisión, textual): "No tocarlos ahora" — el teléfono `+1 (555) 123-4567` y el email de plantilla del `Footer` no se modifican en este cambio; quedan como defecto conocido y separado.
- L11 (implementación): dirección 02 implementada en `feat/landing-pilares` en cuatro unidades: `98031b63` (doc + sistema de diseño + artboards), `04ee6c93` (paleta de la landing, `landing/pillars.ts`, `Pillars`, `Comparison`, test de pilares), `71591ab5` (Hero, Navbar, Services, Footer, App y borrado de `About`), `f455e8d1` (Booking sobre la paleta nueva). Copy de producción sin los datos que el artboard inventó: no se afirma duración de consulta, cadencia de revisión ni resultado clínico, porque el repositorio no los declara. Registro verbal unificado a tuteo, como el resto del sitio.
- L12 (verificación): `tsc --noEmit` sin errores; `vitest run` 331/331 en 39 archivos; `vite build` OK y el CSS emitido resuelve `bg-landing-ink{background-color:var(--landing-ink)}` y `text-landing-terra-text`. Responsive escrito con los breakpoints del diseño pero **no inspeccionado visualmente**: no hay navegador ni herramienta de captura disponible en esta sesión.
- L13 (nota de entrega): la rebanada total son 4 commits con ~2.680 líneas de autoría, muy por encima de las ~400 por unidad. El excedente son casi todos artefactos generados de diseño (`design/system.html` y los tres artboards). La forma de publicación (push, PR, PR encadenado) queda a decisión del usuario; no se publicó nada.
- L14 (requerimiento nuevo, textual): "debemos de colocar el chat con el agente con el bot importantisimo" — el chat del agente pasa a ser un punto de entrada propio dentro de la sección de los tres frentes, no solo el botón flotante. Se implementa como componente reutilizable en la landing de producción (dirección 02).
- L15 (nota): el artboard 01 ya no contiene `#pilares` (se quitó en el comentario `ik69lvyb`), así que la pieza se construye contra la estructura real de `frontend/src/app/components/Pillars.tsx` y no contra el HTML del artboard.
- L16 (implementación y verificación de T13): `gentle-ai-worker` (task mx4p4db2-2-on57) entregó `147692f0`: `AgentChatCta` cierra `#pilares` con una banda `landing-terra-deep` y navega a `/chat` con `useNavigate` (precedente `ChatLauncher.tsx:35`), más el envoltorio `MemoryRouter` en `LandingPillars.test.tsx` sin tocar sus aserciones. RED observado primero (módulo inexistente, y después `useNavigate` fuera de `<Router>`), después GREEN. Verificación independiente del padre: `tsc --noEmit` sale 0 y `vitest run` da 334/334 en 40 archivos. El párrafo va en blanco pleno y no en `text-white/80` porque el blend compone 4,28:1 sobre `#9d5227`, debajo del piso de 4,5:1. Sin inspección visual: no hay navegador en la sesión.
- L17 (decisión, textual): "Reemplazar por la 01 tal como está" — elegida sabiendo que implica perder los tres frentes, el catálogo en la home y la banda del chat dentro de `#pilares`. Implementado en `69235aa6`: `Hero` a una columna y sin índice, `ComoFunciona` en lugar del tríptico, `AgentChatCta` conservado como banda propia (S5 sigue en pie aunque `#pilares` desaparezca), `Pillars`, `Comparison`, `Navbar`, `landing/pillars.ts` y `LandingPillars.test.tsx` borrados, y `ChatLauncher` movido a la paleta de la landing.
- L18 (verificación): RED observado antes de implementar (hero todavía con índice, heading de Booking viejo, módulo `ComoFunciona` inexistente). `tsc --noEmit` 0; `vitest run` 331/331 en 40 archivos; `vite build` OK. El test nuevo chocó con `IntersectionObserver` ausente: se resolvió quitando la animación `whileInView` del bloque, no stubeando el observer. `Booking` pasa a "Elige el motivo y pide tu turno." porque ya no hay frentes que elegir. Paleta: se mantiene `ink`/`terra`, **no** el fondo crema ni el accent verde del artboard 01 — queda como decisión abierta.
- L19 (decisión, textual): "Pasar la landing al look crema + verde del artboard". Se implementa reemplazando los tokens de la landing por un juego con nombres **por rol** (`surface`, `surface-2`, `text`, `text-soft`, `line`, `accent`, `accent-deep`) en lugar de reasignar valores sobre los nombres viejos: si `bg-landing-ink` pasa a pintar el fondo crema, el nombre queda mintiendo. Archivos tocados: `theme.css` y los ocho que consumían la paleta.
- L20 (verificación): `tsc --noEmit` 0; `vitest run` 331/331 en 40 archivos; `vite build` 0. Además, como un token mal escrito de Tailwind no genera CSS y falla en silencio, se verificó en `dist/assets/*.css` que las ocho utilidades nuevas se emiten y resuelven: `bg-landing-surface{background-color:var(--landing-surface)}`, `--landing-surface:#f6f3ec`, `--landing-accent:#1f4b3f`. Contrastes calculados: text 16,5:1, text-soft 7,0:1, accent 8,9:1, blanco sobre accent-deep 13,6:1. Sin inspección visual.
- L21 (entrega publicada, decisión): la rama interna `feat/landing-pilares` no se publica. Los SHAs de la tabla de tareas y de los logs L11-L20 pertenecen a esa historia interna y no existen en el remoto. La entrega sale partida en dos PRs: el código en `feat/landing-code` (`9fc1d09a` más `9e6a9137`, que corrige el finding CRITICAL `R2-booking-white-headings` de la revisión nativa `review-d42fee79584d8ffa`, aprobada y con la autoridad ya quemada) y estos artefactos de diseño y este documento en `docs/landing-design`.

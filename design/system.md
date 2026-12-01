# Design system — vidasaludable

Sincronizado desde `frontend/src/styles/theme.css` (fuente única de tokens) el 2026-06-09.
No contiene valores inventados: todo lo de abajo aparece en los archivos citados.

Fuente: `frontend/src/styles/theme.css`. Los tokens se exponen a Tailwind v4 por `@theme inline` (`frontend/src/styles/theme.css:99-137`), así que cada token genera utilidades (`bg-background`, `text-foreground`, `rounded-lg`, `font-serif`, …).

> La landing pública (`frontend/src/app/App.tsx`) tenía su propia paleta con utilidades sueltas `stone-*` / `emerald-*`. El rediseño de `odd/tasks/landing-pilares.md` la reemplazó por tokens propios: ver **Color — landing** más abajo. Ya no queda ninguna superficie fuera del sistema.

## Color — superficie y texto

| Token | Valor | Uso |
| --- | --- | --- |
| `--background` | `#ffffff` | Fondo base (`frontend/src/styles/theme.css:5`) |
| `--foreground` | `oklch(0.145 0 0)` | Texto base (`frontend/src/styles/theme.css:6`) |
| `--card` | `#ffffff` | Superficie de tarjeta (`frontend/src/styles/theme.css:7`) |
| `--card-foreground` | `oklch(0.145 0 0)` | Texto sobre tarjeta (`frontend/src/styles/theme.css:8`) |
| `--popover` | `oklch(1 0 0)` | Superficie flotante (`frontend/src/styles/theme.css:9`) |
| `--popover-foreground` | `oklch(0.145 0 0)` | Texto en flotante (`frontend/src/styles/theme.css:10`) |

## Color — acción y jerarquía

| Token | Valor | Uso |
| --- | --- | --- |
| `--primary` | `#030213` | Acción primaria, casi negro (`frontend/src/styles/theme.css:11`) |
| `--primary-foreground` | `oklch(1 0 0)` | Texto sobre primario (`frontend/src/styles/theme.css:12`) |
| `--secondary` | `oklch(0.95 0.0058 264.53)` | Acción secundaria (`frontend/src/styles/theme.css:13`) |
| `--secondary-foreground` | `#030213` | Texto sobre secundario (`frontend/src/styles/theme.css:14`) |
| `--muted` | `#ececf0` | Fondo apagado (`frontend/src/styles/theme.css:15`) |
| `--muted-foreground` | `#717182` | Texto secundario (`frontend/src/styles/theme.css:16`) |
| `--accent` | `#e9ebef` | Realce neutro (`frontend/src/styles/theme.css:17`) |
| `--accent-foreground` | `#030213` | Texto sobre realce (`frontend/src/styles/theme.css:18`) |
| `--destructive` | `#d4183d` | Error / acción destructiva (`frontend/src/styles/theme.css:19`) |
| `--destructive-foreground` | `#ffffff` | Texto sobre destructivo (`frontend/src/styles/theme.css:20`) |

## Color — bordes, inputs y foco

| Token | Valor | Uso |
| --- | --- | --- |
| `--border` | `rgba(0, 0, 0, 0.1)` | Bordes por defecto (`frontend/src/styles/theme.css:21`) |
| `--input` | `transparent` | Borde de input (`frontend/src/styles/theme.css:22`) |
| `--input-background` | `#f3f3f5` | Fondo de input (`frontend/src/styles/theme.css:23`) |
| `--switch-background` | `#cbced4` | Switch apagado (`frontend/src/styles/theme.css:24`) |
| `--ring` | `oklch(0.708 0 0)` | Anillo de foco (`frontend/src/styles/theme.css:27`) |

## Color — datos y gráficos

| Token | Valor | Uso |
| --- | --- | --- |
| `--chart-1` | `oklch(0.646 0.222 41.116)` | Serie 1 (`frontend/src/styles/theme.css:28`) |
| `--chart-2` | `oklch(0.6 0.118 184.704)` | Serie 2 (`frontend/src/styles/theme.css:29`) |
| `--chart-3` | `oklch(0.398 0.07 227.392)` | Serie 3 (`frontend/src/styles/theme.css:30`) |
| `--chart-4` | `oklch(0.828 0.189 84.429)` | Serie 4 (`frontend/src/styles/theme.css:31`) |
| `--chart-5` | `oklch(0.769 0.188 70.08)` | Serie 5 (`frontend/src/styles/theme.css:32`) |

## Color — barra lateral del admin

| Token | Valor | Uso |
| --- | --- | --- |
| `--sidebar` | `oklch(0.985 0 0)` | Fondo de la barra (`frontend/src/styles/theme.css:34`) |
| `--sidebar-foreground` | `oklch(0.145 0 0)` | Texto de la barra (`frontend/src/styles/theme.css:35`) |
| `--sidebar-primary` | `#030213` | Ítem activo (`frontend/src/styles/theme.css:36`) |
| `--sidebar-primary-foreground` | `oklch(0.985 0 0)` | Texto del ítem activo (`frontend/src/styles/theme.css:37`) |
| `--sidebar-accent` | `oklch(0.97 0 0)` | Hover de ítem (`frontend/src/styles/theme.css:38`) |
| `--sidebar-accent-foreground` | `oklch(0.205 0 0)` | Texto del hover (`frontend/src/styles/theme.css:39`) |
| `--sidebar-border` | `oklch(0.922 0 0)` | Borde de la barra (`frontend/src/styles/theme.css:40`) |
| `--sidebar-ring` | `oklch(0.708 0 0)` | Foco dentro de la barra (`frontend/src/styles/theme.css:41`) |

Modo oscuro: `.dark` redefine los mismos nombres (`frontend/src/styles/theme.css:44-88`). Ningún componente debe usar un valor hex directo; siempre el token.

## Color — landing

Superficie editorial clara de la landing pública (artboard 01). Nombres por rol: un token llamado `ink` no puede pasar a ser fondo de página sin mentir. Contrastes verificados contra `--landing-surface`: text 16,5:1, text-soft 7,0:1, accent 8,9:1; blanco sobre `--landing-accent-deep` 13,6:1.

| Token | Valor | Uso |
| --- | --- | --- |
| `--landing-surface` | `#f6f3ec` | Fondo base de la landing (`frontend/src/styles/theme.css:47`) |
| `--landing-surface-2` | `#efeade` | Banda alterna y bloque de reserva (`frontend/src/styles/theme.css:48`) |
| `--landing-text` | `#16150f` | Texto principal (`frontend/src/styles/theme.css:49`) |
| `--landing-text-soft` | `#55524a` | Texto secundario (`frontend/src/styles/theme.css:50`) |
| `--landing-line` | `#d8d1bf` | Bordes y separadores (`frontend/src/styles/theme.css:51`) |
| `--landing-accent` | `#1f4b3f` | Verde de marca: eyebrows, precios, foco, hover (`frontend/src/styles/theme.css:52`) |
| `--landing-accent-deep` | `#14332c` | Relleno con texto blanco: botones y banda del chat (`frontend/src/styles/theme.css:53`) |

## Tipografía

| Token | Valor | Uso |
| --- | --- | --- |
| `--font-sans` | `'Inter', ui-sans-serif, system-ui, sans-serif` | Texto e interfaz (`frontend/src/styles/theme.css:100`) |
| `--font-serif` | `'Playfair Display', ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif` | Títulos editoriales (`frontend/src/styles/theme.css:101`) |
| `--font-size` | `16px` | Tamaño raíz de `html` (`frontend/src/styles/theme.css:4`, aplicado en `:141`) |
| `--font-weight-normal` | `400` | Cuerpo (`frontend/src/styles/theme.css:26`) |
| `--font-weight-medium` | `500` | Títulos y botones (`frontend/src/styles/theme.css:25`) |

Escala base de elementos (`@layer base`, `frontend/src/styles/theme.css:144-182`):

| Elemento | Tamaño | Peso | Interlineado |
| --- | --- | --- | --- |
| `h1` | `--text-2xl` | 500 | 1.5 |
| `h2` | `--text-xl` | 500 | 1.5 |
| `h3` | `--text-lg` | 500 | 1.5 |
| `h4` | `--text-base` | 500 | 1.5 |
| `label` | `--text-base` | 500 | 1.5 |
| `button` | `--text-base` | 500 | 1.5 |
| `input` | `--text-base` | 400 | 1.5 |

Las utilidades de Tailwind ganan sobre esta escala porque vive en `@layer base`.

## Radio

| Token | Valor | Uso |
| --- | --- | --- |
| `--radius` | `0.625rem` | Radio base (`frontend/src/styles/theme.css:33`) |
| `--radius-sm` | `calc(var(--radius) - 4px)` | `rounded-sm` (`frontend/src/styles/theme.css:132`) |
| `--radius-md` | `calc(var(--radius) - 2px)` | `rounded-md` (`frontend/src/styles/theme.css:133`) |
| `--radius-lg` | `var(--radius)` | `rounded-lg` (`frontend/src/styles/theme.css:134`) |
| `--radius-xl` | `calc(var(--radius) + 4px)` | `rounded-xl` (`frontend/src/styles/theme.css:135`) |

## Espaciado y sombras

No hay tokens propios de espaciado ni de sombra en `frontend/src/styles/theme.css`: se usa la escala por defecto de Tailwind v4 (`p-*`, `gap-*`, `shadow-*`). No inventar una escala nueva sin registrarla acá.

## Reglas de componentes

- Primitivas shadcn/ui (Radix) en `frontend/src/components/ui/`; consumen los tokens vía `@theme inline`, nunca colores literales.
- `*` recibe `border-border` y `outline-ring/50` en `@layer base` (`frontend/src/styles/theme.css:138-140`), así que todo borde sin clase explícita usa `--border`.
- `body` recibe `bg-background text-foreground` (`frontend/src/styles/theme.css:141-143`).
- Foco visible: siempre `ring` / `outline-ring`, nunca un outline inventado.
- La landing pública (`frontend/src/app/App.tsx:77`) es la única superficie que hoy rompe la regla con utilidades `stone`/`emerald` sueltas.

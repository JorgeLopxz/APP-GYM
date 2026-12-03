# Arquitectura de HIERRO

Mapa del repositorio: qué hace cada archivo y dónde tocar para cambiar cada cosa.

## Visión general

HIERRO es una **PWA local-first**: todo corre en el navegador y los datos viven
en el `localStorage` del dispositivo. No hay base de datos externa ni cuentas.
El único servidor es un Worker de Cloudflare (`worker/`) para las notificaciones
push y el entrenador con IA. El flujo es:

```
   src/data/  ──seed──▶  localStorage  ◀──lee/escribe──  src/App.tsx (estado)
                                                              │ props
                                              ┌───────────────┼───────────────┐
                                         src/views/*     src/components/*  src/lib/*
                                         (pantallas)     (piezas UI)       (lógica pura)
```

## Carpetas

| Ruta | Qué contiene |
|---|---|
| `src/types.ts` | **Todos los tipos de datos**: músculos, material (`Equipment`), ejercicios, series, sesiones (con `variant` y `brand`), rutinas, programas, perfil, ajustes. Si añades un campo nuevo, empieza aquí. |
| `src/data/seed.ts` | Rutinas-plantilla y ejercicios iniciales (los del bloc de notas) + sus vídeos (`SEED_VIDEOS`). |
| `src/data/catalog.ts` | Catálogo general (174 ejercicios en total con los de `seed.ts`), vídeos cortos verificados (`CATALOG_VIDEOS`, `LEGACY_VIDEOS`), variantes por ejercicio (`VARIANTS_OVERRIDE`), variantes que cambian el músculo principal (`VARIANT_MUSCLES`, p. ej. aperturas inclinadas → pecho superior) y **regiones** (Pecho, Espalda…). |
| `src/data/specs.ts` | **Ficha técnica** de cada ejercicio del catálogo: material, compuesto/aislamiento, nivel, unilateral y tres claves de técnica. Se lee por id en tiempo real: corregir una ficha no necesita migración. |
| `src/data/brands.ts` | **Marcas de máquinas** (Technogym, Hammer Strength, Panatta, gym80…) solo como texto, con alias para reconocer texto libre antiguo. |
| `src/lib/storage.ts` | Carga/guardado en `localStorage`, **migraciones de versión**, export/import JSON, estado del temporizador. Si los datos guardados no se entienden, los aparta (se pueden descargar desde Ajustes) en vez de pisarlos. |
| `src/lib/backup.ts` | Copias automáticas en IndexedDB (al abrir y al terminar un entreno; se guardan varios días). |
| `src/lib/viewport.ts` · `scroll.ts` | Alto real de la pantalla y teclado abierto (`html.kb-open`), y el contenedor que hace scroll (`#scroller`). **El documento no se desplaza nunca**: por eso la barra de pestañas no se mueve. |
| `src/lib/update.ts` | Service worker: avisa de «Nueva versión lista» y no recarga hasta que lo pides. |
| `src/lib/plates.ts` | Discos por lado de la barra. |
| `src/lib/stats.ts` | Toda la matemática: RM estimado (Epley), récords, «última vez» por variante **y marca**, series por músculo y semana, racha y objetivo semanal, cronología de récords (`prEvents`). Los calentamientos no cuentan. |
| `src/lib/exercise.ts` | Helpers de ejercicio: ficha efectiva, material según la variante, si procede preguntar la marca, búsqueda sin acentos, agrupado por región. |
| `src/lib/nutrition.ts` | Estimador de calorías (Mifflin-St Jeor) y proteína según objetivo. |
| `src/lib/coach.ts` · `coachChat.ts` | **Entrenador**: qué se le cuenta al modelo (catálogo y, si lo permites, perfil e historial), lectura de la respuesta mientras llega, limpieza de las propuestas (solo ejercicios del catálogo) y cómo se aplican. `coachChat` es la conversación, fuera de React para que siga aunque cierres la hoja. |
| `src/lib/generator.ts` · `src/lib/ai.ts` | Generador de rutinas integrado (sin conexión) y cliente del endpoint antiguo, que sirve de respaldo si el Worker no tiene `/coach`. |
| `src/lib/push.ts` · `notify.ts` · `ics.ts` | Notificaciones push reales, pitido del descanso y evento de calendario. |
| `src/views/WorkoutView.tsx` | Pestaña **Entreno**: hoy (creatina y rutinas semanales; sin recomendar día, lo elige el usuario) → días de la rutina → sesión activa. |
| `src/views/workout/` | Piezas de Entreno: `ActiveSession` (sesión, tarjeta de ejercicio, series, resumen y récords), `Editors` (día y rutina semanal, reordenar arrastrando), `ExercisePicker` (catálogo con filtros), `ExerciseInfoSheet` (vídeo, ficha y claves), `PlateSheet` (discos por lado), `BrandPicker`, `ExerciseCreator`, `AssistantSheet` (asistente sin conexión). |
| `src/views/coach/` | Chat del entrenador: `CoachSheet` (conversación) y `ProposalCard` (rutina propuesta: guardar, actualizar la tuya, empezar o añadir al entreno). |
| `src/views/TimerView.tsx` | Pestaña **Descanso** (estilo Reloj de iOS) y el accesorio flotante sobre la barra de pestañas. |
| `src/views/ProgressView.tsx` | Pestaña **Progreso**: resumen (`ProgressOverview`: constancia, series por semana y récords), gráficas por ejercicio filtrables por variante y marca, y «Mi cuerpo» (peso + calorías). |
| `src/views/MusclesView.tsx` | Pestaña **Músculos**: mapa corporal semanal + puntos débiles. |
| `src/views/HistoryView.tsx` | Pestaña **Historial**: calendario mensual y sesiones por meses. |
| `src/views/SettingsView.tsx` | **Ajustes** (hoja que se abre desde el avatar) y hoja de perfil. |
| `src/components/ui.tsx` | Kit de interfaz estilo iOS: `Sheet` (se cierra arrastrando), `PageHeader` (título grande que se pliega), `Section`/`Row` (listas agrupadas), `Segmented`, `Switch`, `Menu`, `PopupSelect`, `SearchField`, `NumberField`, `LineChart` (se lee arrastrando el dedo), `EmptyState`. |
| `src/components/chrome.tsx` | Contexto del armazón: avatar que abre Ajustes y gesto de «volver» desde el borde. |
| `src/components/MuscleThumb.tsx` | Miniaturas del mapa muscular para listas. Se pintan una vez en canvas y se reutilizan como imagen. |
| `src/components/charts.tsx` | Barras por semana y mapa de actividad. |
| `src/components/dialogs.tsx` | Alertas y avisos breves propios (`confirmDialog`, `promptDialog`, `toast`): no se usa `confirm()` ni `alert()`. |
| `src/components/ErrorBoundary.tsx` | Si algo revienta: recargar o descargar tus datos, nunca pantalla en blanco. |
| `src/components/BodyMap.tsx` | El cuerpo SVG (frente/espalda) y la escala de calor en rojos. |
| `src/App.tsx` | Estado global, 5 pestañas, deslizar entre secciones, persistencia automática, pitido del descanso. |
| `src/index.css` | Toda la estética: tokens claro/oscuro en `:root`, cromo de vidrio, listas agrupadas, hojas, y cada pantalla. |
| `PRODUCT.md` · `.impeccable/` | Contexto de producto y decisiones de diseño (se documentan en `DESIGN.md`). |
| `assets/icon.svg` + `scripts/icons.mjs` | Icono fuente y script que genera los PNG (`npm run icons`). |
| `.github/workflows/deploy.yml` | Despliegue automático a GitHub Pages en cada push a `main`. |
| `vite.config.ts` | Configuración de build, PWA (manifest, service worker) y CSP de seguridad. |

## Diseño

Lenguaje de interfaz de iOS: títulos grandes que se pliegan en la barra, listas
agrupadas, barra de pestañas de vidrio flotante, hojas modales que se arrastran
y menús contextuales. Tipografía del sistema (SF Pro en iPhone/Mac, Inter en el
resto). Apariencia clara u oscura automática según el dispositivo; un único tinte grafito acero sobrio para lo accionable, verde para lo hecho y rojo para lo
destructivo. En iPad y escritorio la barra de pestañas sube arriba y Progreso y
Músculos pasan a dos columnas. Respeta «reducir movimiento» y «reducir transparencia».

## Datos y migraciones

El estado completo es un único objeto `AppData` (ver `src/types.ts`) guardado
bajo la clave `hierro-data-v1`. Lleva un campo `version`; al subirla, añade un
bloque en `migrate()` (`src/lib/storage.ts`) para que nadie pierda datos:

- v1 → v2: músculos detallados, perfil corporal, vídeos.
- v2 → v3: catálogo general de ejercicios.
- v3 → v4: vídeo de técnica en todos los ejercicios.
- v4 → v5: catálogo ampliado a 118 ejercicios.
- v5 → v6: variantes completas por ejercicio.
- v6 → v7: rutinas-día agrupadas en programas semanales.
- v7 → v8: **marcas de máquina** (las variantes «Hammer»/«Technogym» pasan al campo
  `brand` sin perder historial), catálogo de 174 ejercicios y vídeos cortos (solo se
  sustituyen los que el usuario no cambió).

Para añadir ejercicios: defínelos en `CATALOG_EXERCISES`, su ficha en `specs.ts`, su
vídeo en `VIDEOS_V8` (o un mapa nuevo) y sube la versión con una migración que añada
los que falten.

## Seguridad

- El Worker solo guarda la suscripción push y la hora del recordatorio. Al hablar con
  el entrenador, el mensaje pasa por el Worker hasta Gemini; con «Contar con mis datos»
  activado va además un resumen del perfil (sin foto), rutinas y últimos entrenos. No se
  guarda en el Worker.
- El Worker solo atiende a la app (cabecera `Origin`), limita el tamaño y las peticiones de
  IA por IP, y solo envía push a los servidores de Apple, Google, Mozilla y Microsoft.
- CSP (Content-Security-Policy) inyectada en producción: solo se ejecuta código
  del propio dominio y solo se permite el iframe de `youtube-nocookie.com`.
- Lo único sensible es el dispositivo en sí: haz copias desde Ajustes.

## Comandos

```bash
npm run dev      # desarrollo local
npm test         # pruebas de la lógica (vitest)
npm run build    # typecheck + build a dist/
npm run icons    # regenerar iconos PNG
git push         # ⇒ despliega solo a GitHub Pages (antes pasa las pruebas)
cd worker && npx wrangler deploy   # despliega el Worker (aparte, hace falta wrangler login)
```

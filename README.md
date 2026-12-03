# HIERRO 🏋️

Diario de gimnasio personal: registra pesos y series, mide tu progreso y ve los
músculos trabajados cada semana sobre una silueta del cuerpo. Estética negro /
gris / plata con transiciones suaves.

**App web instalable (PWA)** — funciona offline, se instala en el iPhone desde
Safari y guarda todos los datos en el propio móvil.

## Funcionalidades

- **Entreno**: rutinas (PUSH, PULL, LEG, PECHO·ESPALDA…) con ejercicios y
  variantes (Hammer, Technogym, Libre, Polea, Unilateral…). Series con peso ×
  reps, dropsets, fallo y negativas. Cada entreno arranca **pre-rellenado con
  las marcas de la última sesión**: solo corriges lo que cambie y marcas ✓.
- **Entrenador**: un chat con IA que te monta rutinas a medida, revisa la tuya o te
  prepara el entreno de hoy, y las guarda con un toque.
- **Catálogo de ejercicios** (174) agrupado por regiones, con buscador, y
  creador de ejercicios propios con sus músculos.
- **Vídeos de técnica**: cada ejercicio tiene un vídeo de YouTube verificado
  (o pon el tuyo favorito).
- **Temporizador de descanso** con aviso aunque bloquees el móvil (opcional: que arranque
  al marcar una serie).
- **Récords personales** detectados automáticamente al terminar cada entreno.
- **Progreso**: resumen de constancia y récords, y gráfica por ejercicio y variante — peso
  máximo y RM estimado (fórmula de Epley).
- **Mi cuerpo**: perfil (edad, sexo, altura), historial de peso corporal y
  estimador de calorías/proteína según objetivo (definición, recomposición,
  volumen) usando tu frecuencia real de entreno.
- **Músculos**: mapa corporal (frente y espalda) que se enciende en rojos según
  las series semanales por músculo, con detección de **puntos débiles** y
  ejercicios recomendados.
- **Creatina**: recordatorio diario con racha 🔥. Exporta un evento de
  calendario (.ics) con aviso diario — la forma fiable de tener notificación en
  iOS sin servidores.
- **Copia de seguridad**: exporta/importa todos tus datos en JSON, y copias automáticas en
  el propio móvil.

La estructura del código está documentada en
[docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Desarrollo

```bash
npm install
npm run dev      # servidor local
npm run build    # compila a dist/
npm run icons    # regenera los iconos PNG desde assets/icon.svg
```

Stack: React 18 + TypeScript + Vite + vite-plugin-pwa. Los datos viven en
`localStorage` del dispositivo; un Worker de Cloudflare (`worker/`) lleva las
notificaciones y el entrenador.

Los cuerpos anatómicos del mapa muscular provienen de
[react-native-body-highlighter](https://github.com/HichamELBSI/react-native-body-highlighter)
(MIT, © 2022 ELABBASSI Hicham), convertidos con `npm run bodymap`.

## Instalar en el móvil

**iPhone (Safari):** abre la URL → botón **Compartir** → **«Añadir a pantalla
de inicio»** → abre HIERRO desde el icono.

**Android (Chrome):** abre la URL → menú **⋮** → **«Añadir a pantalla de
inicio»** (o el aviso «Instalar app»). Funciona igual: pantalla completa y
offline.

> Los datos se guardan en el móvil (no en GitHub ni en ningún servidor). Haz
> una copia de seguridad desde Ajustes de vez en cuando.

## Despliegue

Cada push a `main` despliega automáticamente a GitHub Pages mediante
`.github/workflows/deploy.yml`.

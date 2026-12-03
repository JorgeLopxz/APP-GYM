import type { AppData, ExerciseDef, MuscleId } from '../types'
import { buildSeedData, seedExercisesWithVideos, SEED_VIDEOS } from '../data/seed'
import {
  CATALOG_EXERCISES,
  CATALOG_VIDEOS,
  catalogExercisesWithVideos,
  LEGACY_VIDEOS
} from '../data/catalog'
import { knownBrand, normalizeText } from '../data/brands'

export const CURRENT_VERSION = 9

const KEY = 'hierro-data-v1'

/** v1 → v2: músculos detallados (pecho dividido, deltoides por cabeza, etc.) */
const V1_MUSCLE_MAP: Record<string, MuscleId[]> = {
  pecho: ['pecho_superior', 'pecho_inferior'],
  hombro_anterior: ['deltoide_anterior'],
  hombro_lateral: ['deltoide_lateral'],
  hombro_posterior: ['deltoide_posterior']
}

function mapV1Muscles(muscles: string[]): MuscleId[] {
  return muscles.flatMap((m) => V1_MUSCLE_MAP[m] ?? [m as MuscleId])
}

function migrate(parsed: AppData & { profile?: AppData['profile'] }): AppData {
  let data = parsed
  if (data.version === 1) {
    const seedCatalog = new Map(seedExercisesWithVideos().map((e) => [e.id, e]))
    data = {
      ...data,
      version: 2,
      // los ejercicios de serie se sustituyen por su definición v2 (músculos
      // detallados + vídeo); los creados por el usuario se remapean genérico
      exercises: data.exercises.map((e: ExerciseDef) => {
        const seed = seedCatalog.get(e.id)
        if (seed) return { ...seed, variants: e.variants }
        return {
          ...e,
          primary: mapV1Muscles(e.primary as unknown as string[]),
          secondary: mapV1Muscles(e.secondary as unknown as string[])
        }
      }),
      profile: data.profile ?? { pesoLog: [] }
    }
  }
  if (data.version === 2) {
    // v2 → v3: se añade el catálogo general de ejercicios (sin duplicar)
    const existing = new Set(data.exercises.map((e) => e.id))
    data = {
      ...data,
      version: 3,
      exercises: [
        ...data.exercises,
        ...CATALOG_EXERCISES.filter((e) => !existing.has(e.id))
      ]
    }
  }
  if (data.version === 3) {
    // v3 → v4: vídeo de técnica precargado en TODOS los ejercicios que no
    // tengan uno propio (los puestos por el usuario se respetan)
    const allVideos = { ...SEED_VIDEOS, ...CATALOG_VIDEOS }
    data = {
      ...data,
      version: 4,
      exercises: data.exercises.map((e) =>
        !e.videoUrl && allVideos[e.id] ? { ...e, videoUrl: allVideos[e.id] } : e
      )
    }
  }
  if (data.version === 4) {
    // v4 → v5: amplía el catálogo con los 36 ejercicios nuevos (con vídeo),
    // sin duplicar ni tocar los del usuario
    const existing = new Set(data.exercises.map((e) => e.id))
    const nuevos = catalogExercisesWithVideos().filter((e) => !existing.has(e.id))
    data = { ...data, version: 5, exercises: [...data.exercises, ...nuevos] }
  }
  if (data.version === 5) {
    // v5 → v6: variantes completas (máquina, multipower, unilateral…) en los
    // ejercicios de serie/catálogo. Respeta los creados por el usuario.
    const canon = new Map(
      [...seedExercisesWithVideos(), ...catalogExercisesWithVideos()].map((e) => [
        e.id,
        e.variants
      ])
    )
    data = {
      ...data,
      version: 6,
      exercises: data.exercises.map((e) =>
        canon.has(e.id) ? { ...e, variants: canon.get(e.id)! } : e
      )
    }
  }
  if (data.version === 6 || !Array.isArray(data.programs)) {
    // v6 → v7: las rutinas-día existentes se agrupan en un programa semanal
    const dayIds = data.routines.map((r) => r.id)
    data = {
      ...data,
      version: Math.max(7, data.version),
      programs:
        Array.isArray(data.programs) && data.programs.length > 0
          ? data.programs
          : dayIds.length > 0
            ? [
                {
                  id: 'prog-default',
                  name: 'Mi rutina semanal',
                  dayIds,
                  daysPerWeek: dayIds.length
                }
              ]
            : []
    }
  }
  if (data.version === 7) {
    data = migrateToV8(data)
  }
  if (data.version === 8) {
    data = migrateToV9(data)
  }
  return data
}

/**
 * v8 → v9: nombres del catálogo actualizados (p. ej. «Contractora (pec deck)»).
 * Los ejercicios del catálogo no se pueden renombrar desde la app, así que se
 * sincronizan con su nombre canónico; los creados por el usuario no se tocan.
 */
function migrateToV9(data: AppData): AppData {
  const canon = new Map(
    [...seedExercisesWithVideos(), ...catalogExercisesWithVideos()].map((e) => [e.id, e.name])
  )
  return {
    ...data,
    version: 9,
    exercises: data.exercises.map((e) => {
      const name = canon.get(e.id)
      return name && name !== e.name ? { ...e, name } : e
    })
  }
}

/**
 * v7 → v8: marcas de máquina y catálogo ampliado.
 * - Las variantes que eran marcas («Hammer», «Technogym») pasan al campo
 *   `brand` en sesiones y rutinas, así su historial sigue enlazado.
 * - Los ejercicios que ganan variantes asignan la primera a lo ya registrado.
 * - Se añaden los ejercicios nuevos y se actualizan los vídeos de técnica que
 *   el usuario no cambió (los largos se sustituyeron por otros más cortos).
 */
function migrateToV8(data: AppData): AppData {
  const canonList = [...seedExercisesWithVideos(), ...catalogExercisesWithVideos()]
  const canon = new Map(canonList.map((e) => [e.id, e]))
  const previous = new Map(data.exercises.map((e) => [e.id, e]))

  const exercises: ExerciseDef[] = data.exercises.map((e) => {
    const c = canon.get(e.id)
    if (!c) {
      const variants = e.variants.filter((v) => !knownBrand(v))
      return variants.length === e.variants.length ? e : { ...e, variants }
    }
    const shipped = [...(LEGACY_VIDEOS[e.id] ?? []), c.videoUrl]
    const ownVideo = !!e.videoUrl && !shipped.includes(e.videoUrl)
    return {
      ...e,
      variants: c.variants,
      videoUrl: ownVideo ? e.videoUrl : c.videoUrl ?? e.videoUrl
    }
  })
  for (const c of canonList) if (!previous.has(c.id)) exercises.push(c)

  const defs = new Map(exercises.map((e) => [e.id, e]))
  const fix = <T extends { exerciseId: string; variant?: string; brand?: string }>(x: T): T => {
    const def = defs.get(x.exerciseId)
    const before = previous.get(x.exerciseId)
    let { variant, brand } = x
    const asBrand = knownBrand(variant)
    if (asBrand && !brand) {
      brand = asBrand.name
      variant = def?.variants.find((v) => normalizeText(v) === 'maquina')
    }
    if (!variant && def && def.variants.length > 0 && before && before.variants.length === 0) {
      variant = def.variants[0]
    }
    return variant === x.variant && brand === x.brand ? x : { ...x, variant, brand }
  }

  return {
    ...data,
    version: 8,
    exercises,
    sessions: data.sessions.map((s) => ({ ...s, exercises: s.exercises.map(fix) })),
    routines: data.routines.map((r) => (r.items ? { ...r, items: r.items.map(fix) } : r))
  }
}

/**
 * Rellena lo que pueda faltar (copias antiguas, datos de una versión más nueva
 * o editados a mano) para que ninguna pantalla se rompa por un campo ausente.
 */
export function normalize(data: AppData): AppData {
  const seed = buildSeedData()
  const list = <T>(v: T[] | undefined, fallback: T[]): T[] => (Array.isArray(v) ? v : fallback)
  const settings = { ...seed.settings, ...(data.settings ?? {}) }
  const profile = { ...seed.profile, ...(data.profile ?? {}) }
  return {
    ...data,
    exercises: list(data.exercises, seed.exercises)
      .filter((e) => !!e && typeof e.id === 'string')
      .map((e) =>
        Array.isArray(e.variants) && Array.isArray(e.primary) && Array.isArray(e.secondary)
          ? e
          : {
              ...e,
              variants: list(e.variants, []),
              primary: list(e.primary, []),
              secondary: list(e.secondary, [])
            }
      ),
    routines: list(data.routines, []).map((r) =>
      Array.isArray(r.exerciseIds)
        ? r
        : { ...r, exerciseIds: (r.items ?? []).map((i) => i.exerciseId) }
    ),
    programs: list(data.programs, []).map((p) =>
      Array.isArray(p.dayIds) ? p : { ...p, dayIds: [] }
    ),
    sessions: list(data.sessions, [])
      .filter((s) => !!s && typeof s.date === 'string')
      .map((s) =>
        Array.isArray(s.exercises) && s.exercises.every((l) => Array.isArray(l.sets))
          ? s
          : {
              ...s,
              exercises: list(s.exercises, []).map((l) => ({ ...l, sets: list(l.sets, []) }))
            }
      ),
    settings: { ...settings, creatineTaken: list(settings.creatineTaken, []) },
    profile: { ...profile, pesoLog: list(profile.pesoLog, []) }
  }
}

/** Datos que no se pudieron leer: se apartan en vez de perderse. */
const RESCUE_KEY = 'hierro-rescue-v1'

export function rescuedRaw(): string | null {
  try {
    return localStorage.getItem(RESCUE_KEY)
  } catch {
    return null
  }
}

export function clearRescued(): void {
  try {
    localStorage.removeItem(RESCUE_KEY)
  } catch {
    // nada
  }
}

/** true = hay datos ilegibles que no se pudieron apartar: no escribir encima. */
let locked = false

export function loadData(): AppData {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    return buildSeedData() // almacenamiento bloqueado: la app vive en memoria
  }
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as AppData
      if (!parsed || typeof parsed.version !== 'number' || parsed.version < 1) {
        throw new Error('formato desconocido')
      }
      // versión más nueva que esta app (caché antigua): se lee tal cual,
      // JAMÁS se sustituye por la semilla
      const migrated = normalize(parsed.version > CURRENT_VERSION ? parsed : migrate(parsed))
      if (migrated.version !== parsed.version) saveData(migrated)
      return migrated
    } catch {
      // ilegible: se guarda aparte para poder recuperarlo desde Ajustes
      try {
        localStorage.setItem(RESCUE_KEY, raw)
      } catch {
        // sin sitio para la copia: no se toca el original
        locked = true
        return buildSeedData()
      }
    }
  }
  const seed = buildSeedData()
  saveData(seed)
  return seed
}

/** Guarda los datos. false = el móvil no dejó (almacenamiento lleno). */
export function saveData(data: AppData): boolean {
  if (locked) return false
  try {
    localStorage.setItem(KEY, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

/** Texto de una copia → datos válidos (o error legible). */
export function parseBackup(text: string): AppData {
  const parsed = JSON.parse(text) as AppData
  if (
    !parsed ||
    typeof parsed.version !== 'number' ||
    parsed.version < 1 ||
    !Array.isArray(parsed.sessions) ||
    !Array.isArray(parsed.exercises) ||
    !Array.isArray(parsed.routines) ||
    typeof parsed.settings !== 'object' ||
    parsed.settings === null
  ) {
    throw new Error('Archivo no válido')
  }
  if (parsed.version > CURRENT_VERSION) throw new Error('La copia es de una versión más nueva')
  return normalize(migrate(parsed))
}

export function exportJSON(data: AppData): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json'
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const stamp = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `hierro-backup-${stamp}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function importJSON(file: File): Promise<AppData> {
  return file.text().then(parseBackup)
}

export function resetData(): AppData {
  locked = false
  localStorage.removeItem(KEY)
  localStorage.removeItem(TIMER_KEY)
  return loadData()
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

// ---------------------------------------------------------------------------
// Temporizador de descanso: persiste para sobrevivir a cambios de pestaña,
// cierres de la app y bloqueos de pantalla (endsAt es un timestamp absoluto).
// ---------------------------------------------------------------------------

export interface TimerState {
  /** segundos elegidos */
  duration: number
  /** timestamp de fin si está corriendo (o ya terminado) */
  endsAt: number | null
  /** segundos restantes si está en pausa */
  pausedRemaining: number | null
  /** duración del descanso en curso si no es la elegida (la de un ejercicio) */
  total?: number
}

const TIMER_KEY = 'hierro-timer-v1'

export function loadTimer(defaultDuration: number): TimerState {
  try {
    const raw = localStorage.getItem(TIMER_KEY)
    if (raw) {
      const t = JSON.parse(raw) as TimerState
      if (typeof t.duration === 'number' && t.duration >= 15) {
        // si terminó hace más de 10 minutos, vuelve al reposo
        if (t.endsAt !== null && Date.now() - t.endsAt > 10 * 60 * 1000) {
          return { duration: t.duration, endsAt: null, pausedRemaining: null }
        }
        return t
      }
    }
  } catch {
    // estado corrupto: reposo
  }
  return { duration: defaultDuration, endsAt: null, pausedRemaining: null }
}

export function saveTimer(t: TimerState): void {
  try {
    localStorage.setItem(TIMER_KEY, JSON.stringify(t))
  } catch {
    // sin almacenamiento: el timer vivirá solo en memoria
  }
}

/** Pide a iOS/Android que no borre el almacenamiento de la app instalada. */
export function requestPersistence(): void {
  try {
    void navigator.storage?.persist?.()
  } catch {
    // no soportado: no pasa nada
  }
}

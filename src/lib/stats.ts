import type {
  AppData,
  ExerciseDef,
  ExerciseLog,
  MuscleId,
  Session,
  SetEntry
} from '../types'
import { currentBodyweight } from '../types'
import { musclesFor } from './exercise'

/** 1RM estimado (fórmula de Epley). Para comparar series con distintas reps. */
export function e1rm(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0
  if (reps === 1) return weight // una repetición YA es el 1RM
  return weight * (1 + reps / 30)
}

/** Series que cuentan: el calentamiento no suma volumen, récords ni músculos. */
export function isWorking(set: SetEntry): boolean {
  return set.tag !== 'calentamiento'
}

export function workingSets(sets: SetEntry[]): SetEntry[] {
  return sets.every(isWorking) ? sets : sets.filter(isWorking)
}

/** Peso corporal que tenías en esa fecha (el último registro hasta entonces). */
export function bodyweightAt(profile: AppData['profile'], iso: string): number | null {
  const log = profile.pesoLog
  if (log.length === 0) return null
  const day = todayKey(new Date(iso))
  let found: number | null = null
  for (const e of log) if (e.date <= day) found = e.kg
  // antes del primer registro: el más antiguo es la mejor aproximación
  return found ?? log[0].kg
}

/**
 * Kilos "base" de una serie: el peso corporal en ejercicios como dominadas.
 * Con fecha usa el peso de ese día, para no reescribir el pasado al cambiar.
 */
export function exerciseBase(
  data: AppData,
  def: ExerciseDef | undefined,
  date?: string
): number {
  if (!def?.bodyweight) return 0
  return (date ? bodyweightAt(data.profile, date) : currentBodyweight(data.profile)) ?? 0
}

export function setVolume(set: SetEntry, base = 0): number {
  let v = (set.weight + base) * set.reps
  if (set.tag === 'dropset' && set.dropWeight != null && set.dropReps) {
    v += (set.dropWeight + base) * set.dropReps
  }
  return v
}

export function logVolume(log: ExerciseLog, base = 0): number {
  return workingSets(log.sets).reduce((acc, set) => acc + setVolume(set, base), 0)
}

export function sessionSetCount(session: Session): number {
  return session.exercises.reduce((acc, log) => acc + log.sets.length, 0)
}

// Se piden muchas veces por pantalla (una por tarjeta de ejercicio): se
// calculan una sola vez por versión inmutable de los datos.
const finishedCache = new WeakMap<Session[], Session[]>()

/** Entrenos terminados, del más antiguo al más reciente. No mutar. */
export function finishedSessions(data: AppData): Session[] {
  let list = finishedCache.get(data.sessions)
  if (!list) {
    list = data.sessions
      .filter((s) => s.finished)
      .sort((a, b) => a.date.localeCompare(b.date))
    finishedCache.set(data.sessions, list)
  }
  return list
}

const indexCache = new WeakMap<ExerciseDef[], Map<string, ExerciseDef>>()

/** Ejercicios por id. */
export function exerciseIndex(data: AppData): Map<string, ExerciseDef> {
  let map = indexCache.get(data.exercises)
  if (!map) {
    map = new Map(data.exercises.map((e) => [e.id, e]))
    indexCache.set(data.exercises, map)
  }
  return map
}

/** Compara variante o marca tratando "sin valor" como cadena vacía. */
const same = (a?: string, b?: string) => (a ?? '') === (b ?? '')

/**
 * Filtro de variante/marca en historial y gráficas: undefined = todas;
 * '' = solo registros sin variante/marca; texto = exactamente esa.
 */
const passes = (filter: string | undefined, value?: string) =>
  filter === undefined || same(filter, value)

/** Última vez que se hizo un ejercicio con ESA variante y ESA marca. */
export function lastLog(
  data: AppData,
  exerciseId: string,
  variant: string | undefined,
  brand: string | undefined,
  excludeSessionId?: string
): { date: string; sets: SetEntry[] } | null {
  const sessions = finishedSessions(data)
  for (let i = sessions.length - 1; i >= 0; i--) {
    const session = sessions[i]
    if (session.id === excludeSessionId) continue
    const log = session.exercises.find(
      (l) =>
        l.exerciseId === exerciseId &&
        same(l.variant, variant) &&
        same(l.brand, brand) &&
        l.sets.length > 0
    )
    if (log) return { date: session.date, sets: log.sets }
  }
  return null
}

/** Último registro del ejercicio con cualquier variante y marca. */
export function lastLogAny(
  data: AppData,
  exerciseId: string,
  excludeSessionId?: string
): { date: string; variant?: string; brand?: string; sets: SetEntry[] } | null {
  const sessions = finishedSessions(data)
  for (let i = sessions.length - 1; i >= 0; i--) {
    const session = sessions[i]
    if (session.id === excludeSessionId) continue
    const log = session.exercises.find(
      (l) => l.exerciseId === exerciseId && l.sets.length > 0
    )
    if (log) {
      return { date: session.date, variant: log.variant, brand: log.brand, sets: log.sets }
    }
  }
  return null
}

/** Copia las series de una sesión anterior como plantilla (sin marcar hechas). */
export function prefillSets(sets: SetEntry[]): SetEntry[] {
  return sets.map((s) => ({ ...s, done: false }))
}

/** Marcas usadas con un ejercicio, de la más reciente a la más antigua. */
export function brandsForExercise(data: AppData, exerciseId: string): string[] {
  const out: string[] = []
  const sessions = finishedSessions(data)
  for (let i = sessions.length - 1; i >= 0; i--) {
    for (const log of sessions[i].exercises) {
      if (log.exerciseId === exerciseId && log.brand && !out.includes(log.brand)) {
        out.push(log.brand)
      }
    }
  }
  return out
}

/** Marcas usadas en cualquier ejercicio, de la más reciente a la más antigua. */
export function recentBrands(data: AppData): string[] {
  const out: string[] = []
  const sessions = finishedSessions(data)
  for (let i = sessions.length - 1; i >= 0; i--) {
    for (const log of sessions[i].exercises) {
      if (log.brand && !out.includes(log.brand)) out.push(log.brand)
    }
  }
  for (const r of data.routines) {
    for (const it of r.items ?? []) if (it.brand && !out.includes(it.brand)) out.push(it.brand)
  }
  return out
}

/** Variantes y marcas con registros de un ejercicio (para filtrar gráficas). */
export function loggedDimensions(
  data: AppData,
  exerciseId: string
): { variants: string[]; brands: string[]; unbranded: boolean } {
  const variants: string[] = []
  const brands: string[] = []
  let unbranded = false
  for (const s of finishedSessions(data)) {
    for (const log of s.exercises) {
      if (log.exerciseId !== exerciseId || log.sets.length === 0) continue
      if (log.variant && !variants.includes(log.variant)) variants.push(log.variant)
      if (log.brand) {
        if (!brands.includes(log.brand)) brands.push(log.brand)
      } else unbranded = true
    }
  }
  return { variants, brands, unbranded }
}

export interface ExercisePoint {
  date: string
  sessionId: string
  maxWeight: number
  maxE1rm: number
  maxReps: number
  volume: number
}

/**
 * Serie temporal de un ejercicio a lo largo de las sesiones, filtrada por
 * variante y marca (undefined = todas). En ejercicios a peso corporal, si hay
 * peso registrado en el perfil, los kilos incluyen el cuerpo.
 */
export function exerciseSeries(
  data: AppData,
  exerciseId: string,
  variant: string | undefined,
  brand?: string
): ExercisePoint[] {
  const def = getExercise(data, exerciseId)
  const points: ExercisePoint[] = []
  for (const session of finishedSessions(data)) {
    const base = exerciseBase(data, def, session.date)
    const logs = session.exercises.filter(
      (l) =>
        l.exerciseId === exerciseId && passes(variant, l.variant) && passes(brand, l.brand)
    )
    const sets = logs.flatMap((l) => workingSets(l.sets))
    if (sets.length === 0) continue
    points.push({
      date: session.date,
      sessionId: session.id,
      maxWeight: Math.max(...sets.map((s) => s.weight + base)),
      maxE1rm: Math.max(...sets.map((s) => e1rm(s.weight + base, s.reps))),
      maxReps: Math.max(...sets.map((s) => s.reps)),
      volume: logs.reduce((acc, l) => acc + logVolume(l, base), 0)
    })
  }
  return points
}

export interface BestSet {
  weight: number
  reps: number
  value: number
}

/**
 * Mejores series de un ejercicio CON contexto: el mejor peso con sus reps
 * ("100×6"), las más reps con su peso y el mejor RM con la serie que lo produjo.
 */
export function bestSets(
  data: AppData,
  exerciseId: string,
  variant: string | undefined,
  brand?: string
): { byWeight: BestSet | null; byReps: BestSet | null; byE1rm: BestSet | null } {
  const def = getExercise(data, exerciseId)
  let byWeight: BestSet | null = null
  let byReps: BestSet | null = null
  let byE1rm: BestSet | null = null
  for (const session of finishedSessions(data)) {
    const base = exerciseBase(data, def, session.date)
    for (const log of session.exercises) {
      if (log.exerciseId !== exerciseId) continue
      if (!passes(variant, log.variant) || !passes(brand, log.brand)) continue
      for (const set of workingSets(log.sets)) {
        const w = set.weight + base
        const rm = e1rm(w, set.reps)
        if (!byWeight || w > byWeight.weight || (w === byWeight.weight && set.reps > byWeight.reps)) {
          byWeight = { weight: w, reps: set.reps, value: w }
        }
        if (!byReps || set.reps > byReps.reps || (set.reps === byReps.reps && w > byReps.weight)) {
          byReps = { weight: w, reps: set.reps, value: set.reps }
        }
        if (!byE1rm || rm > byE1rm.value) {
          byE1rm = { weight: w, reps: set.reps, value: rm }
        }
      }
    }
  }
  return { byWeight, byReps, byE1rm }
}

export interface PRs {
  maxWeight: number
  maxE1rm: number
  maxReps: number
}

/** Récords previos del ejercicio con esa variante y esa marca. */
export function prsBefore(
  data: AppData,
  exerciseId: string,
  variant: string | undefined,
  brand: string | undefined,
  beforeSessionId: string,
  beforeDate?: string
): PRs {
  const prs: PRs = { maxWeight: 0, maxE1rm: 0, maxReps: 0 }
  for (const session of finishedSessions(data)) {
    if (session.id === beforeSessionId) continue
    // un récord solo puede compararse contra sesiones ANTERIORES
    if (beforeDate && session.date >= beforeDate) continue
    for (const log of session.exercises) {
      if (log.exerciseId !== exerciseId) continue
      if (!same(log.variant, variant) || !same(log.brand, brand)) continue
      for (const set of workingSets(log.sets)) {
        prs.maxWeight = Math.max(prs.maxWeight, set.weight)
        prs.maxE1rm = Math.max(prs.maxE1rm, e1rm(set.weight, set.reps))
        prs.maxReps = Math.max(prs.maxReps, set.reps)
      }
    }
  }
  return prs
}

// ---------------------------------------------------------------------------
// Semana y mapa muscular
// ---------------------------------------------------------------------------

/** Lunes 00:00 de la semana actual + offset (0 = esta semana, -1 = pasada...). */
export function weekStart(offset: number): Date {
  const now = new Date()
  const day = (now.getDay() + 6) % 7 // 0 = lunes
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day)
  monday.setDate(monday.getDate() + offset * 7)
  return monday
}

export function weekLabel(offset: number): string {
  if (offset === 0) return 'Esta semana'
  if (offset === -1) return 'Semana pasada'
  const start = weekStart(offset)
  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  const fmt = (d: Date) =>
    d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
  return `${fmt(start)} – ${fmt(end)}`
}

export interface MuscleWeek {
  /** Series efectivas por músculo (directas 1.0 + secundarias 0.5) */
  sets: Partial<Record<MuscleId, number>>
  /** Ejercicios que contribuyeron a cada músculo */
  sources: Partial<Record<MuscleId, Map<string, number>>>
  sessionCount: number
}

export function muscleWeek(data: AppData, offset: number): MuscleWeek {
  const start = weekStart(offset)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  const result: MuscleWeek = { sets: {}, sources: {}, sessionCount: 0 }
  const defs = exerciseIndex(data)

  for (const session of finishedSessions(data)) {
    const d = new Date(session.date)
    if (d < start || d >= end) continue
    result.sessionCount++
    for (const log of session.exercises) {
      const def = defs.get(log.exerciseId)
      const count = workingSets(log.sets).length
      if (!def || count === 0) continue
      const add = (muscle: MuscleId, amount: number) => {
        result.sets[muscle] = (result.sets[muscle] ?? 0) + amount
        const map = result.sources[muscle] ?? new Map<string, number>()
        map.set(def.name, (map.get(def.name) ?? 0) + amount)
        result.sources[muscle] = map
      }
      const muscles = musclesFor(def, log.variant)
      for (const m of muscles.primary) add(m, count)
      for (const m of muscles.secondary) add(m, count * 0.5)
    }
  }
  return result
}

/**
 * Media de series semanales por músculo en las últimas 4 semanas (solo cuenta
 * semanas con algún entreno, para no diluir la media con vacaciones).
 */
export function muscleWeeklyAverage(data: AppData): {
  avg: Partial<Record<MuscleId, number>>
  weeks: number
} {
  let weeks = 0
  const total: Partial<Record<MuscleId, number>> = {}
  // solo semanas COMPLETAS (-1..-4): la semana en curso a medias diluiría la
  // media y marcaría puntos débiles falsos un lunes
  for (let o = -1; o >= -4; o--) {
    const w = muscleWeek(data, o)
    if (w.sessionCount === 0) continue
    weeks++
    for (const [m, s] of Object.entries(w.sets)) {
      total[m as MuscleId] = (total[m as MuscleId] ?? 0) + (s ?? 0)
    }
  }
  // sin histórico todavía: usa la semana actual como mejor aproximación
  if (weeks === 0) {
    const w = muscleWeek(data, 0)
    if (w.sessionCount > 0) {
      weeks = 1
      for (const [m, s] of Object.entries(w.sets)) {
        total[m as MuscleId] = s ?? 0
      }
    }
  }
  const avg: Partial<Record<MuscleId, number>> = {}
  if (weeks > 0) {
    for (const [m, s] of Object.entries(total)) {
      avg[m as MuscleId] = (s ?? 0) / weeks
    }
  }
  return { avg, weeks }
}

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------

export function fmtWeight(w: number): string {
  return w.toLocaleString('es-ES', { maximumFractionDigits: 2 })
}

export function fmtSet(set: SetEntry, bodyweight?: boolean): string {
  const base = bodyweight && set.weight === 0
    ? `${set.reps}`
    : `${fmtWeight(set.weight)}×${set.reps}`
  if (set.tag === 'dropset' && set.dropWeight != null) {
    return `${base} +drop ${fmtWeight(set.dropWeight)}×${set.dropReps ?? '?'}`
  }
  if (set.tag === 'negativas' && set.negReps) return `${base} +${set.negReps} neg`
  if (set.tag === 'fallo') return `${base} (fallo)`
  if (set.tag === 'calentamiento') return `${base} (cal.)`
  return base
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  })
}

/** "hoy", "ayer", "hace 3 días" o la fecha corta si hace más de una semana. */
export function fmtRelative(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((startOf(today) - startOf(d)) / 86400000)
  if (days <= 0) return 'hoy'
  if (days === 1) return 'ayer'
  if (days < 7) return `hace ${days} días`
  return fmtDate(iso)
}

export function todayKey(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Racha de días seguidos tomando la creatina (contando hoy si está marcada). */
export function creatineStreak(taken: string[]): number {
  const set = new Set(taken)
  let streak = 0
  const cursor = new Date()
  if (!set.has(todayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (set.has(todayKey(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export function getExercise(data: AppData, id: string): ExerciseDef | undefined {
  return exerciseIndex(data).get(id)
}

// ---------------------------------------------------------------------------
// Resumen: semanas, rachas y récords a lo largo del tiempo
// ---------------------------------------------------------------------------

export interface WeekSummary {
  offset: number
  start: Date
  sessions: Session[]
  sets: number
  /** lunes..domingo: ¿entrenaste? */
  days: boolean[]
}

function sessionsInWeek(data: AppData, offset: number): Session[] {
  const start = weekStart(offset)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return finishedSessions(data).filter((s) => {
    const d = new Date(s.date)
    return d >= start && d < end
  })
}

export function weekSummary(data: AppData, offset: number): WeekSummary {
  const sessions = sessionsInWeek(data, offset)
  const days = Array.from({ length: 7 }, () => false)
  let sets = 0
  for (const s of sessions) {
    days[(new Date(s.date).getDay() + 6) % 7] = true
    sets += s.exercises.reduce((acc, l) => acc + workingSets(l.sets).length, 0)
  }
  return { offset, start: weekStart(offset), sessions, sets, days }
}

/** Objetivo semanal: el que pongas o los días de la rutina que sigues. */
export function weeklyGoal(data: AppData): number {
  if (data.settings.weeklyGoal) return data.settings.weeklyGoal
  const list = finishedSessions(data)
  let program = data.programs[0]
  for (let i = list.length - 1; i >= 0; i--) {
    const found = data.programs.find((p) => p.dayIds.includes(list[i].routineId))
    if (found) {
      program = found
      break
    }
  }
  return Math.max(1, Math.min(7, program?.dayIds.length || 3))
}

/**
 * Semanas seguidas cumpliendo el objetivo. La semana en curso suma si ya está
 * cumplida, pero no rompe la racha mientras no acabe.
 */
export function weekStreak(data: AppData, goal = weeklyGoal(data)): number {
  const perWeek = new Map<number, number>()
  const monday = weekStart(0).getTime()
  for (const s of finishedSessions(data)) {
    const d = new Date(s.date)
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    // redondeo por día para que el cambio de hora no mueva de semana un entreno
    const offset = Math.floor(Math.round((midnight - monday) / 86400000) / 7)
    perWeek.set(offset, (perWeek.get(offset) ?? 0) + 1)
  }
  let streak = (perWeek.get(0) ?? 0) >= goal ? 1 : 0
  for (let o = -1; (perWeek.get(o) ?? 0) >= goal; o--) streak++
  return streak
}

export interface PREvent {
  date: string
  sessionId: string
  exerciseId: string
  variant?: string
  brand?: string
  kind: 'weight' | 'e1rm' | 'reps'
  value: number
  before: number
}

const prCache = new WeakMap<Session[], PREvent[]>()

/**
 * Récords batidos en orden cronológico, por ejercicio · variante · marca. La
 * primera vez no es récord: no hay con qué comparar.
 */
export function prEvents(data: AppData): PREvent[] {
  const cached = prCache.get(data.sessions)
  if (cached) return cached
  const best = new Map<string, PRs>()
  const out: PREvent[] = []
  for (const session of finishedSessions(data)) {
    for (const log of session.exercises) {
      const def = getExercise(data, log.exerciseId)
      const sets = workingSets(log.sets)
      if (!def || sets.length === 0) continue
      const key = [log.exerciseId, log.variant ?? '', log.brand ?? ''].join('|')
      const prev = best.get(key)
      const now = bestOf(sets)
      const pr = prev ? comparePR(prev, now, !!def.bodyweight) : null
      if (pr) {
        out.push({
          date: session.date,
          sessionId: session.id,
          exerciseId: log.exerciseId,
          variant: log.variant,
          brand: log.brand,
          ...pr
        })
      }
      best.set(key, {
        maxWeight: Math.max(prev?.maxWeight ?? 0, now.maxWeight),
        maxE1rm: Math.max(prev?.maxE1rm ?? 0, now.maxE1rm),
        maxReps: Math.max(prev?.maxReps ?? 0, now.maxReps)
      })
    }
  }
  prCache.set(data.sessions, out)
  return out
}

export function bestOf(sets: SetEntry[]): PRs {
  return {
    maxWeight: Math.max(0, ...sets.map((s) => s.weight)),
    maxE1rm: Math.max(0, ...sets.map((s) => e1rm(s.weight, s.reps))),
    maxReps: Math.max(0, ...sets.map((s) => s.reps))
  }
}

/** ¿Las series de hoy baten lo anterior? El récord más relevante, o null. */
export function comparePR(
  before: PRs,
  now: PRs,
  bodyweight: boolean
): Pick<PREvent, 'kind' | 'value' | 'before'> | null {
  if (bodyweight) {
    // sin historial no hay récord; el lastre manda sobre las repeticiones
    if (before.maxReps === 0) return null
    if (now.maxWeight > before.maxWeight) {
      return { kind: 'weight', value: now.maxWeight, before: before.maxWeight }
    }
    if (now.maxReps > before.maxReps) {
      return { kind: 'reps', value: now.maxReps, before: before.maxReps }
    }
    return null
  }
  if (before.maxWeight > 0 && now.maxWeight > before.maxWeight) {
    return { kind: 'weight', value: now.maxWeight, before: before.maxWeight }
  }
  if (before.maxE1rm > 0 && now.maxE1rm > before.maxE1rm + 0.01) {
    return { kind: 'e1rm', value: now.maxE1rm, before: before.maxE1rm }
  }
  return null
}

/** "80 kg", "12 reps", "+5 kg" (lastre)… */
export function fmtPR(kind: PREvent['kind'], value: number, bodyweight?: boolean): string {
  if (kind === 'reps') return `${value} reps`
  const kg = fmtWeight(Math.round(value * 10) / 10)
  return `${bodyweight && kind === 'weight' ? '+' : ''}${kg} kg`
}

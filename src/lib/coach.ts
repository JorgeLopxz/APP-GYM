import type {
  AppData,
  ExerciseLog,
  MuscleId,
  Program,
  Routine,
  RoutineItem,
  Session,
  SetEntry,
  TrainingGoal
} from '../types'
import { currentBodyweight, EQUIPMENT_LABEL, GOAL_LABEL, MUSCLE_NAMES } from '../types'
import { exerciseSpecs, getRoutineItems, logLabel } from './exercise'
import { estimateCalories, OBJETIVO_LABEL } from './nutrition'
import {
  finishedSessions,
  fmtSet,
  getExercise,
  lastLog,
  lastLogAny,
  muscleWeeklyAverage,
  todayKey,
  weeklyGoal,
  weekSummary
} from './stats'
import { uid } from './storage'

/**
 * Lógica del entrenador (chat): lo que se le cuenta de ti, cómo se lee su
 * respuesta según llega y cómo una propuesta suya se convierte en rutinas o en
 * un entreno de verdad. Sin red ni React: todo se puede probar.
 */

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface ProposedExercise {
  exerciseId: string
  variant?: string
  sets: number
  reps: number
  /** Solo si el entrenador propone un peso concreto */
  weight?: number
  restSec?: number
  note?: string
}

export interface ProposedDay {
  /** Día existente que se modifica */
  routineId?: string
  name: string
  exercises: ProposedExercise[]
}

export interface Proposal {
  /** Rutina semanal o un entreno suelto para hoy */
  kind: 'program' | 'workout'
  /** Rutina existente que se modifica */
  programId?: string
  name: string
  goal?: TrainingGoal
  days: ProposedDay[]
}

export interface CoachReply {
  reply: string
  suggestions: string[]
  proposal?: Proposal
}

// ---------------------------------------------------------------------------
// Lo que se le cuenta de ti
// ---------------------------------------------------------------------------

const MUSCLES = Object.keys(MUSCLE_NAMES) as MuscleId[]

/** Catálogo compacto: una línea por ejercicio. */
export function coachCatalog(data: AppData): string {
  return data.exercises
    .map((e) => {
      const specs = exerciseSpecs(e)
      const secondary = e.secondary.map((m) => MUSCLE_NAMES[m]).join(', ')
      return [
        e.id,
        e.name,
        e.primary.map((m) => MUSCLE_NAMES[m]).join(', ') + (secondary ? ` (+ ${secondary})` : ''),
        EQUIPMENT_LABEL[specs.equipment] + (specs.mechanic ? `, ${specs.mechanic}` : ''),
        e.variants.length ? `variantes: ${e.variants.join(' / ')}` : ''
      ]
        .filter(Boolean)
        .join(' | ')
    })
    .join('\n')
}

function itemLine(data: AppData, item: RoutineItem): string {
  const name = getExercise(data, item.exerciseId)?.name ?? item.exerciseId
  const sets = item.targetSets ?? []
  const label = logLabel(item.variant, item.brand)
  return `  - ${item.exerciseId} (${name}${label ? ` · ${label}` : ''})${
    sets.length ? `: ${sets.map((s) => fmtSet(s)).join(', ')}` : ''
  }`
}

function sessionLine(data: AppData, s: Session): string {
  const logs = s.exercises.map((l) => {
    const def = getExercise(data, l.exerciseId)
    const label = logLabel(l.variant, l.brand)
    return `${def?.name ?? l.exerciseId}${label ? ` (${label})` : ''} ${l.sets
      .map((x) => fmtSet(x, def?.bodyweight))
      .join(', ')}`
  })
  return `- ${s.date.slice(0, 10)} ${s.routineName}${s.durationMin ? ` (${s.durationMin} min)` : ''}: ${logs.join('; ')}${
    s.note ? `. Nota: ${s.note}` : ''
  }`
}

/** Resumen en texto de perfil, rutinas e historial. */
export function coachContext(
  data: AppData,
  opts: { share: boolean; programId?: string } = { share: true }
): string {
  const out: string[] = [`Hoy es ${todayKey()}.`]

  out.push('RUTINAS ACTUALES:')
  if (data.programs.length === 0) out.push('(ninguna)')
  for (const p of data.programs) {
    out.push(
      `Rutina ${p.id} «${p.name}»${p.goal ? `, objetivo ${GOAL_LABEL[p.goal]}` : ''}${
        p.id === opts.programId ? ' ← es la que tiene abierta ahora' : ''
      }`
    )
    for (const id of p.dayIds) {
      const r = data.routines.find((x) => x.id === id)
      if (!r) continue
      out.push(` Día ${r.id} «${r.name}»`)
      for (const item of getRoutineItems(data, r)) out.push(itemLine(data, item))
    }
  }

  const active = data.sessions.find((s) => !s.finished)
  if (active) {
    out.push('ENTRENO EN CURSO AHORA MISMO:')
    out.push(`«${active.routineName}»`)
    for (const l of active.exercises) {
      const def = getExercise(data, l.exerciseId)
      const done = l.sets.filter((s) => s.done).length
      out.push(`  - ${l.exerciseId} (${def?.name ?? ''}): ${done} de ${l.sets.length} series hechas`)
    }
  }

  if (!opts.share) {
    out.push('El usuario ha preferido no compartir su perfil ni su historial.')
    return out.join('\n')
  }

  const p = data.profile
  const bw = currentBodyweight(p)
  const body = [
    p.nombre ? `se llama ${p.nombre.trim().split(/\s+/)[0]}` : '',
    p.edad ? `${p.edad} años` : '',
    p.sexo === 'F' ? 'mujer' : p.sexo === 'M' ? 'hombre' : '',
    p.alturaCm ? `${p.alturaCm} cm` : '',
    bw ? `${bw} kg` : '',
    p.objetivo ? `objetivo: ${OBJETIVO_LABEL[p.objetivo]}` : ''
  ].filter(Boolean)
  out.push(`PERFIL: ${body.join(', ') || 'sin datos'}.`)
  const cal = estimateCalories(data)
  if (cal) {
    out.push(
      `Calorías estimadas: mantenimiento ${cal.tdee}, objetivo ${cal.target} kcal; proteína ${cal.proteinMin}–${cal.proteinMax} g.`
    )
  }

  const week = weekSummary(data, 0)
  out.push(
    `ESTA SEMANA: ${week.sessions.length} de ${weeklyGoal(data)} entrenos, ${week.sets} series.`
  )

  const { avg, weeks } = muscleWeeklyAverage(data)
  if (weeks > 0) {
    out.push(
      `SERIES SEMANALES POR MÚSCULO (media de ${weeks} sem.): ${MUSCLES.map(
        (m) => `${MUSCLE_NAMES[m]} ${Math.round((avg[m] ?? 0) * 10) / 10}`
      ).join(', ')}.`
    )
  }

  const sessions = finishedSessions(data)
  if (sessions.length > 0) {
    out.push(`ÚLTIMOS ENTRENOS (de ${sessions.length}):`)
    for (const s of sessions.slice(-10).reverse()) out.push(sessionLine(data, s))
  }

  const notes = Object.entries(data.exerciseNotes ?? {})
  if (notes.length > 0) {
    out.push(`NOTAS FIJAS: ${notes.map(([k, v]) => `${k.split('|')[0]}: ${v}`).join('; ')}`)
  }
  return out.join('\n')
}

// ---------------------------------------------------------------------------
// Leer la respuesta según llega
// ---------------------------------------------------------------------------

/** Texto de `reply` en un JSON que puede estar a medias. */
export function partialReply(raw: string): string {
  const m = /"reply"\s*:\s*"/.exec(raw)
  if (!m) return ''
  let out = ''
  for (let i = m.index + m[0].length; i < raw.length; i++) {
    const c = raw[i]
    if (c === '"') break
    if (c !== '\\') {
      out += c
      continue
    }
    const next = raw[++i]
    if (next === undefined) break
    if (next === 'u') {
      const hex = raw.slice(i + 1, i + 5)
      if (hex.length < 4) break
      out += String.fromCharCode(parseInt(hex, 16))
      i += 4
    } else {
      out += ({ n: '\n', t: '\t', r: '', b: '', f: '' } as Record<string, string>)[next] ?? next
    }
  }
  // medio emoji (par sustituto partido): mejor esperar al siguiente trozo
  const last = out.charCodeAt(out.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? out.slice(0, -1) : out
}

/** Quita el bloque de código en el que a veces viene envuelta. */
function unfence(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
}

/** Si la respuesta llegó entera. Gemini saturado puede cortarla a mitad. */
export function isWholeReply(raw: string): boolean {
  try {
    const parsed = JSON.parse(unfence(raw)) as { reply?: unknown } | null
    return typeof parsed?.reply === 'string'
  } catch {
    return false
  }
}

export function parseCoachReply(raw: string, data: AppData): CoachReply {
  const text = unfence(raw)
  let parsed: { reply?: unknown; suggestions?: unknown; proposal?: unknown } | null = null
  try {
    parsed = JSON.parse(text)
  } catch {
    // respuesta cortada: se salva lo que haya de texto
  }
  if (!parsed || typeof parsed !== 'object') {
    const partial = partialReply(text)
    return { reply: partial || (text.startsWith('{') ? '' : text), suggestions: [] }
  }
  const suggestions = Array.isArray(parsed.suggestions)
    ? parsed.suggestions
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 60))
        .slice(0, 4)
    : []
  return {
    reply: typeof parsed.reply === 'string' ? parsed.reply.trim() : '',
    suggestions,
    proposal: cleanProposal(parsed.proposal, data)
  }
}

// ---------------------------------------------------------------------------
// Validar una propuesta: el modelo puede inventar, la app no
// ---------------------------------------------------------------------------

const GOALS = Object.keys(GOAL_LABEL) as TrainingGoal[]

const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) return undefined
  return Math.min(hi, Math.max(lo, n))
}

const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''

function knownVariants(data: AppData, exerciseId: string): string[] {
  const def = getExercise(data, exerciseId)
  const out = new Set(def?.variants ?? [])
  for (const r of data.routines) {
    for (const it of r.items ?? []) {
      if (it.exerciseId === exerciseId && it.variant) out.add(it.variant)
    }
  }
  const last = lastLogAny(data, exerciseId)
  if (last?.variant) out.add(last.variant)
  return [...out]
}

function cleanExercise(raw: unknown, data: AppData): ProposedExercise | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  const id = text(e.exerciseId, 80)
  const def = getExercise(data, id)
  if (!def) return null
  const variants = knownVariants(data, id)
  const asked = text(e.variant, 60)
  const variant =
    variants.find((v) => v.toLowerCase() === asked.toLowerCase()) ??
    lastLogAny(data, id)?.variant ??
    def.variants[0]
  const weight = num(e.weight, 0, 500)
  const rest = num(e.restSec, 0, 600)
  const note = text(e.note, 140)
  return {
    exerciseId: id,
    ...(variant ? { variant } : {}),
    sets: Math.round(num(e.sets, 1, 10) ?? 3),
    reps: Math.round(num(e.reps, 1, 100) ?? 10),
    ...(weight ? { weight: Math.round(weight * 4) / 4 } : {}),
    ...(rest && rest >= 15 ? { restSec: Math.round(rest / 5) * 5 } : {}),
    ...(note ? { note } : {})
  }
}

export function cleanProposal(raw: unknown, data: AppData): Proposal | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const p = raw as Record<string, unknown>
  const kind = p.kind === 'workout' ? 'workout' : 'program'
  const program = data.programs.find((x) => x.id === p.programId)
  const days: ProposedDay[] = []
  const used = new Set<string>()
  for (const d of Array.isArray(p.days) ? p.days.slice(0, 7) : []) {
    if (!d || typeof d !== 'object') continue
    const day = d as Record<string, unknown>
    const exercises = (Array.isArray(day.exercises) ? day.exercises.slice(0, 16) : [])
      .map((e) => cleanExercise(e, data))
      .filter((e): e is ProposedExercise => e !== null)
    if (exercises.length === 0) continue
    const routineId = text(day.routineId, 80)
    // un mismo día no puede reescribirse dos veces, y solo los de esa rutina
    const mine = program?.dayIds.includes(routineId) && !used.has(routineId)
    if (mine) used.add(routineId)
    days.push({
      ...(mine ? { routineId } : {}),
      name: text(day.name, 40) || `Día ${days.length + 1}`,
      exercises
    })
  }
  if (days.length === 0) return undefined
  const goal = GOALS.find((g) => g === p.goal)
  return {
    kind,
    ...(kind === 'program' && program ? { programId: program.id } : {}),
    name: text(p.name, 60) || program?.name || (kind === 'workout' ? days[0].name : 'Rutina a medida'),
    ...(goal ? { goal } : {}),
    days: kind === 'workout' ? days.slice(0, 1) : days
  }
}

// ---------------------------------------------------------------------------
// Aplicar una propuesta
// ---------------------------------------------------------------------------

/** Peso de partida: el propuesto, el de la rutina o el de tu última vez. */
function weightFor(data: AppData, e: ProposedExercise, old?: RoutineItem): number {
  if (e.weight) return e.weight
  const last = lastLog(data, e.exerciseId, e.variant, old?.brand)
  return last?.sets[0]?.weight ?? old?.targetSets?.[0]?.weight ?? 0
}

function setsOf(e: ProposedExercise, weight: number): SetEntry[] {
  return Array.from({ length: e.sets }, () => ({ weight, reps: e.reps }))
}

/** La marca de tu gimnasio no la sabe el entrenador: la última que usaste. */
function brandFor(data: AppData, e: ProposedExercise): string | undefined {
  const any = lastLogAny(data, e.exerciseId)
  return any && (any.variant ?? '') === (e.variant ?? '') ? any.brand : undefined
}

function toItem(data: AppData, e: ProposedExercise, old?: RoutineItem): RoutineItem {
  const brand = old?.brand ?? brandFor(data, e)
  return {
    exerciseId: e.exerciseId,
    variant: e.variant,
    brand,
    restSec: e.restSec ?? old?.restSec,
    targetSets: setsOf(e, weightFor(data, e, { exerciseId: e.exerciseId, ...old, brand }))
  }
}

function toRoutine(data: AppData, day: ProposedDay, old?: Routine): Routine {
  const pool = old ? [...getRoutineItems(data, old)] : []
  const items = day.exercises.map((e) => {
    let i = pool.findIndex(
      (it) => it.exerciseId === e.exerciseId && (it.variant ?? '') === (e.variant ?? '')
    )
    if (i < 0) i = pool.findIndex((it) => it.exerciseId === e.exerciseId)
    const [match] = i >= 0 ? pool.splice(i, 1) : []
    return toItem(data, e, match)
  })
  return {
    id: old?.id ?? uid(),
    name: day.name,
    exerciseIds: items.map((i) => i.exerciseId),
    items
  }
}

/** Guarda la propuesta como rutina nueva. */
export function saveAsNew(data: AppData, p: Proposal): { data: AppData; programId: string } {
  const routines = p.days.map((d) => toRoutine(data, d))
  const program: Program = {
    id: uid(),
    name: p.name,
    dayIds: routines.map((r) => r.id),
    goal: p.goal,
    daysPerWeek: routines.length,
    ai: true
  }
  return {
    data: {
      ...data,
      routines: [...data.routines, ...routines],
      programs: [...data.programs, program]
    },
    programId: program.id
  }
}

/** Cambia una rutina existente conservando los días (y su historial). */
export function applyToProgram(data: AppData, p: Proposal): AppData {
  const program = data.programs.find((x) => x.id === p.programId)
  if (!program) return saveAsNew(data, p).data
  const next = p.days.map((d) =>
    toRoutine(
      data,
      d,
      d.routineId ? data.routines.find((r) => r.id === d.routineId) : undefined
    )
  )
  const byId = new Map(next.map((r) => [r.id, r]))
  const fresh = next.filter((r) => !data.routines.some((x) => x.id === r.id))
  return {
    ...data,
    routines: [...data.routines.map((r) => byId.get(r.id) ?? r), ...fresh],
    programs: data.programs.map((x) =>
      x.id === program.id
        ? {
            ...x,
            name: p.name,
            goal: p.goal ?? x.goal,
            dayIds: next.map((r) => r.id),
            daysPerWeek: next.length
          }
        : x
    )
  }
}

function toLog(data: AppData, e: ProposedExercise): ExerciseLog {
  const brand = brandFor(data, e)
  return {
    exerciseId: e.exerciseId,
    variant: e.variant,
    brand,
    restSec: e.restSec,
    sets: setsOf(e, weightFor(data, e, { exerciseId: e.exerciseId, brand }))
  }
}

/** Empieza hoy un entreno con el primer día de la propuesta. */
export function startProposed(data: AppData, p: Proposal): AppData {
  if (data.sessions.some((s) => !s.finished)) return addToActive(data, p)
  const day = p.days[0]
  const session: Session = {
    id: uid(),
    date: new Date().toISOString(),
    routineId: 'entrenador',
    routineName: p.name || day.name,
    finished: false,
    exercises: day.exercises.map((e) => toLog(data, e))
  }
  return { ...data, sessions: [...data.sessions, session] }
}

/** Con un entreno abierto: añade lo que no esté ya. */
export function addToActive(data: AppData, p: Proposal): AppData {
  return {
    ...data,
    sessions: data.sessions.map((s) => {
      if (s.finished) return s
      const has = new Set(s.exercises.map((l) => l.exerciseId))
      const extra = p.days[0].exercises
        .filter((e) => !has.has(e.exerciseId))
        .map((e) => toLog(data, e))
      return { ...s, exercises: [...s.exercises, ...extra] }
    })
  }
}

/** Ejercicios de la propuesta que no estaban en el día que modifica. */
export function newExercises(data: AppData, day: ProposedDay): Set<string> {
  const old = day.routineId ? data.routines.find((r) => r.id === day.routineId) : undefined
  if (!old) return new Set()
  const had = new Set(getRoutineItems(data, old).map((i) => i.exerciseId))
  return new Set(day.exercises.map((e) => e.exerciseId).filter((id) => !had.has(id)))
}

// ---------------------------------------------------------------------------
// Arranque de la conversación
// ---------------------------------------------------------------------------

export function starters(data: AppData, programId?: string): string[] {
  const program = data.programs.find((p) => p.id === programId)
  if (data.sessions.some((s) => !s.finished)) {
    return [
      'La máquina que toca está ocupada, ¿qué hago en su lugar?',
      'Voy justo de tiempo: recórtame lo que queda',
      '¿Cuánto debería descansar entre series?'
    ]
  }
  if (program) {
    return [
      `Revisa «${program.name}» y dime qué cambiarías`,
      'Ajústala para que cada día dure menos de una hora',
      'Quiero darle más caña a un músculo'
    ]
  }
  const list = ['Hazme una rutina a medida']
  if (data.programs.length > 0) list.push('Revisa mi rutina y dime qué mejorar')
  if (finishedSessions(data).length > 3) list.push('¿Cómo voy? Analiza mis últimas semanas')
  list.push('Hoy solo tengo 40 minutos, móntame un entreno')
  return list.slice(0, 4)
}

// ---------------------------------------------------------------------------
// Modo compatible: el servidor antiguo solo sabe generar rutinas enteras
// ---------------------------------------------------------------------------

export function wantsRoutine(message: string): boolean {
  return /rutina|semana|d[ií]as|plan\b|split|full ?body|torso|ppl|entreno|h[aá]zme|m[oó]ntame|cambia|gener/i.test(
    message
  )
}

export function daysAsked(message: string, fallback: number): number {
  const words: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 }
  const m = /(\d|dos|tres|cuatro|cinco|seis)\s*d[ií]as/i.exec(message)
  const n = m ? (words[m[1].toLowerCase()] ?? Number(m[1])) : fallback
  return Math.max(2, Math.min(6, n || fallback))
}

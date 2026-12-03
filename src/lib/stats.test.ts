import { describe, expect, it } from 'vitest'
import type { AppData, Session, SetEntry } from '../types'
import { buildSeedData } from '../data/seed'
import {
  bodyweightAt,
  comparePR,
  e1rm,
  exerciseSeries,
  muscleWeek,
  prEvents,
  logVolume,
  weekStart,
  weekStreak,
  weekSummary,
  weeklyGoal
} from './stats'

const at = (offset: number, day = 0, hour = 18) => {
  const d = weekStart(offset)
  d.setDate(d.getDate() + day)
  d.setHours(hour)
  return d.toISOString()
}

const session = (date: string, sets: SetEntry[], exerciseId = 'press-inclinado', extra: Partial<Session> = {}): Session => ({
  id: date + exerciseId,
  date,
  routineId: 'push',
  routineName: 'PUSH',
  finished: true,
  exercises: [{ exerciseId, sets }],
  ...extra
})

const withSessions = (sessions: Session[], patch: Partial<AppData> = {}): AppData => ({
  ...buildSeedData(),
  sessions,
  ...patch
})

describe('e1rm', () => {
  it('una repetición ya es el 1RM', () => expect(e1rm(100, 1)).toBe(100))
  it('Epley a partir de 2', () => expect(e1rm(100, 10)).toBeCloseTo(133.33, 1))
  it('0 si no hay peso o reps', () => expect(e1rm(0, 5) + e1rm(50, 0)).toBe(0))
})

describe('calentamiento', () => {
  const sets: SetEntry[] = [
    { weight: 200, reps: 20, tag: 'calentamiento' },
    { weight: 50, reps: 10 }
  ]
  it('no suma volumen', () => {
    const s = session(at(0), sets)
    expect(logVolume(s.exercises[0])).toBe(500)
  })
  it('no cuenta como serie del músculo', () => {
    const w = muscleWeek(withSessions([session(at(0), sets)]), 0)
    expect(w.sets.pecho_superior).toBe(1)
  })
  it('no es récord', () => {
    const d = withSessions([
      session(at(-2), [{ weight: 50, reps: 10 }]),
      session(at(-1), sets)
    ])
    expect(prEvents(d)).toEqual([])
  })
  it('no sale en la gráfica', () => {
    expect(exerciseSeries(withSessions([session(at(-1), sets)]), 'press-inclinado', undefined)[0].maxWeight).toBe(50)
  })
})

describe('peso corporal histórico', () => {
  const profile = { pesoLog: [{ date: '2026-01-01', kg: 70 }, { date: '2026-06-01', kg: 80 }] }
  it('usa el de esa fecha', () => {
    expect(bodyweightAt(profile, '2026-03-01T10:00:00')).toBe(70)
    expect(bodyweightAt(profile, '2026-07-01T10:00:00')).toBe(80)
  })
  it('antes del primer registro usa el más antiguo', () =>
    expect(bodyweightAt(profile, '2025-01-01T10:00:00')).toBe(70))
  it('null sin registros', () => expect(bodyweightAt({ pesoLog: [] }, '2026-01-01')).toBeNull())
})

describe('récords', () => {
  it('la primera vez no es récord y la siguiente mejora sí', () => {
    const d = withSessions([
      session(at(-3), [{ weight: 50, reps: 10 }]),
      session(at(-2), [{ weight: 55, reps: 8 }]),
      session(at(-1), [{ weight: 55, reps: 8 }])
    ])
    expect(prEvents(d)).toMatchObject([{ kind: 'weight', value: 55, before: 50 }])
  })
  it('separa variantes y marcas', () => {
    const d = withSessions([
      session(at(-2), [{ weight: 50, reps: 10 }]),
      { ...session(at(-1), []), exercises: [{ exerciseId: 'press-inclinado', brand: 'Technogym', sets: [{ weight: 90, reps: 10 }] }] }
    ])
    expect(prEvents(d)).toEqual([])
  })
  it('a peso corporal, lastre o más repeticiones', () => {
    const a = { maxWeight: 0, maxE1rm: 0, maxReps: 8 }
    expect(comparePR(a, { ...a, maxReps: 10 }, true)).toMatchObject({ kind: 'reps', value: 10 })
    expect(comparePR(a, { maxWeight: 5, maxE1rm: 6, maxReps: 5 }, true)).toMatchObject({ kind: 'weight' })
    expect(comparePR(a, a, true)).toBeNull()
  })
})

describe('semana', () => {
  it('resume sesiones, series y días', () => {
    const w = weekSummary(
      withSessions([
        session(at(0, 0), [{ weight: 10, reps: 10 }]),
        session(at(0, 2), [{ weight: 10, reps: 10 }, { weight: 10, reps: 10 }])
      ]),
      0
    )
    expect(w.sessions).toHaveLength(2)
    expect(w.sets).toBe(3)
    expect(w.days).toEqual([true, false, true, false, false, false, false])
  })
  it('objetivo: el elegido o los días de la rutina', () => {
    expect(weeklyGoal(withSessions([]))).toBe(4)
    const d = withSessions([])
    expect(weeklyGoal({ ...d, settings: { ...d.settings, weeklyGoal: 2 } })).toBe(2)
  })
  it('la semana en curso no rompe la racha', () => {
    const s = [-1, -2, -3].map((o) => session(at(o), [{ weight: 1, reps: 1 }]))
    expect(weekStreak(withSessions(s), 1)).toBe(3)
    expect(weekStreak(withSessions([...s, session(at(0), [{ weight: 1, reps: 1 }])]), 1)).toBe(4)
    expect(weekStreak(withSessions([s[0], s[2]]), 1)).toBe(1)
  })
})

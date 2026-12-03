import { describe, expect, it } from 'vitest'
import { buildSeedData } from '../data/seed'
import type { AppData } from '../types'
import {
  addToActive,
  applyToProgram,
  cleanProposal,
  coachCatalog,
  coachContext,
  daysAsked,
  newExercises,
  parseCoachReply,
  partialReply,
  saveAsNew,
  startProposed,
  wantsRoutine,
  isWholeReply
} from './coach'

const data: AppData = buildSeedData()
const program = data.programs[0]
const day = data.routines.find((r) => r.id === program.dayIds[0])!
const ids = data.exercises.slice(0, 3).map((e) => e.id)

describe('respuesta a medias', () => {
  it('extrae el texto según llega', () => {
    expect(partialReply('{"rep')).toBe('')
    expect(partialReply('{"reply": "Hola, ma')).toBe('Hola, ma')
    expect(partialReply('{"reply":"Di \\"press\\"\\n- uno","sugg')).toBe('Di "press"\n- uno')
  })
  it('aguanta cortes a mitad de un escape', () => {
    expect(partialReply('{"reply":"a\\')).toBe('a')
    expect(partialReply('{"reply":"a\\u00f')).toBe('a')
    expect(partialReply('{"reply":"a\\u00f1')).toBe('añ')
    expect(partialReply('{"reply":"a\\ud83d')).toBe('a')
  })
  it('si el JSON se corta, salva el texto', () => {
    expect(parseCoachReply('{"reply":"Te propongo esto","proposal":{"ki', data)).toEqual({
      reply: 'Te propongo esto',
      suggestions: []
    })
  })
  it('sabe si ha llegado entera', () => {
    expect(isWholeReply('{\n  "reply": "')).toBe(false)
    expect(isWholeReply('')).toBe(false)
    expect(isWholeReply('{"error":"x"}')).toBe(false)
    expect(isWholeReply('{"reply":"Hola","suggestions":[]}')).toBe(true)
    expect(isWholeReply('```json\n{"reply":"Hola"}\n```')).toBe(true)
  })
  it('acepta un bloque de código', () => {
    expect(parseCoachReply('```json\n{"reply":"Vale","suggestions":["A",3,""]}\n```', data)).toMatchObject({
      reply: 'Vale',
      suggestions: ['A']
    })
  })
})

describe('validación', () => {
  it('descarta ejercicios inventados y acota los números', () => {
    const p = cleanProposal(
      {
        kind: 'program',
        name: 'X',
        goal: 'volar',
        days: [
          { name: 'A', exercises: [{ exerciseId: 'inventado', sets: 3, reps: 8 }] },
          {
            name: 'B',
            exercises: [{ exerciseId: ids[0], sets: 99, reps: -3, weight: '62,5', restSec: 5, variant: 'Nada' }]
          }
        ]
      },
      data
    )!
    expect(p.days).toHaveLength(1)
    expect(p.days[0].exercises[0]).toMatchObject({ exerciseId: ids[0], sets: 10, reps: 1, weight: 62.5 })
    expect(p.days[0].exercises[0].restSec).toBeUndefined()
    expect(p.goal).toBeUndefined()
  })
  it('sin nada válido no hay propuesta', () => {
    expect(cleanProposal({ kind: 'program', days: [] }, data)).toBeUndefined()
    expect(cleanProposal('hola', data)).toBeUndefined()
  })
  it('solo acepta días de la rutina que dice cambiar, y una vez', () => {
    const p = cleanProposal(
      {
        programId: program.id,
        days: [
          { routineId: day.id, name: 'A', exercises: [{ exerciseId: ids[0] }] },
          { routineId: day.id, name: 'B', exercises: [{ exerciseId: ids[0] }] },
          { routineId: 'otro', name: 'C', exercises: [{ exerciseId: ids[0] }] }
        ]
      },
      data
    )!
    expect(p.days.map((d) => d.routineId)).toEqual([day.id, undefined, undefined])
  })
})

describe('aplicar', () => {
  const raw = {
    kind: 'program',
    programId: program.id,
    name: 'Retocada',
    days: [
      {
        routineId: day.id,
        name: 'Día 1',
        exercises: [{ exerciseId: day.exerciseIds[0], sets: 4, reps: 6 }, { exerciseId: 'plancha', sets: 2, reps: 30 }]
      }
    ]
  }
  it('cambia el día sin cambiar su id y conserva la marca', () => {
    const base: AppData = {
      ...data,
      routines: data.routines.map((r) =>
        r.id === day.id
          ? { ...r, items: [{ exerciseId: day.exerciseIds[0], brand: 'Technogym', restSec: 200 }] }
          : r
      )
    }
    const p = cleanProposal(raw, base)!
    const next = applyToProgram(base, p)
    const r = next.routines.find((x) => x.id === day.id)!
    expect(next.programs[0]).toMatchObject({ id: program.id, name: 'Retocada', dayIds: [day.id] })
    expect(r.items![0]).toMatchObject({ brand: 'Technogym', restSec: 200 })
    expect(r.items![0].targetSets).toHaveLength(4)
    expect(next.routines).toHaveLength(base.routines.length)
    expect(newExercises(base, p.days[0]).has('plancha')).toBe(true)
  })
  it('guardar como nueva no toca lo que hay', () => {
    const p = cleanProposal(raw, data)!
    const { data: next, programId } = saveAsNew(data, p)
    expect(next.programs).toHaveLength(data.programs.length + 1)
    expect(next.programs.find((x) => x.id === programId)!.dayIds[0]).not.toBe(day.id)
    expect(next.routines.find((r) => r.id === day.id)).toEqual(day)
  })
  it('empezar hoy usa tu último peso si no propone uno', () => {
    const id = ids[0]
    const variant = data.exercises.find((e) => e.id === id)!.variants[0]
    const base: AppData = {
      ...data,
      sessions: [
        {
          id: 's',
          date: '2026-01-01T10:00:00Z',
          routineId: 'x',
          routineName: 'X',
          finished: true,
          exercises: [{ exerciseId: id, variant, sets: [{ weight: 42.5, reps: 8 }] }]
        }
      ]
    }
    const p = cleanProposal({ kind: 'workout', name: 'Exprés', days: [{ name: 'Hoy', exercises: [{ exerciseId: id, sets: 2, reps: 12 }] }] }, base)!
    const next = startProposed(base, p)
    const active = next.sessions.find((s) => !s.finished)!
    expect(active.routineName).toBe('Exprés')
    expect(active.exercises[0].sets).toEqual([
      { weight: 42.5, reps: 12 },
      { weight: 42.5, reps: 12 }
    ])
    // con uno en curso, añade en vez de abrir otro
    const again = startProposed(next, p)
    expect(again.sessions.filter((s) => !s.finished)).toHaveLength(1)
    expect(addToActive(next, p).sessions.find((s) => !s.finished)!.exercises).toHaveLength(1)
  })
})

describe('contexto', () => {
  const withProfile: AppData = { ...data, profile: { ...data.profile, edad: 33, pesoLog: [{ date: '2026-01-01', kg: 77 }] } }
  it('incluye las rutinas con sus ids', () => {
    expect(coachContext(data)).toContain(program.id)
    expect(coachCatalog(data)).toContain(ids[0])
  })
  it('sin permiso no cuenta perfil ni historial', () => {
    expect(coachContext(withProfile, { share: true })).toContain('77 kg')
    expect(coachContext(withProfile, { share: false })).not.toContain('77 kg')
  })
})

describe('modo compatible', () => {
  it('entiende los días', () => {
    expect(daysAsked('quiero entrenar 4 días', 3)).toBe(4)
    expect(daysAsked('tres dias por semana', 5)).toBe(3)
    expect(daysAsked('algo para pecho', 5)).toBe(5)
    expect(wantsRoutine('hazme una rutina')).toBe(true)
    expect(wantsRoutine('¿cuánta proteína tomo?')).toBe(false)
  })
})

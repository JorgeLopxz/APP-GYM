import { beforeEach, describe, expect, it } from 'vitest'
import { buildSeedData } from '../data/seed'
import { CURRENT_VERSION, loadData, normalize, parseBackup, rescuedRaw, saveData } from './storage'

const KEY = 'hierro-data-v1'

function fakeStorage(limit = Infinity) {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new Error('QuotaExceededError')
      map.set(k, v)
    },
    removeItem: (k: string) => void map.delete(k)
  }
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage(), configurable: true, writable: true })
})

describe('no perder datos', () => {
  it('una versión MÁS NUEVA que la app no se sustituye por la semilla', () => {
    const mine = { ...buildSeedData(), version: CURRENT_VERSION + 1, sessions: [{ id: 'a', date: '2026-01-01', routineId: 'x', routineName: 'X', exercises: [], finished: true }] }
    localStorage.setItem(KEY, JSON.stringify(mine))
    expect(loadData().sessions).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem(KEY)!).sessions).toHaveLength(1)
  })
  it('un JSON ilegible se aparta en vez de perderse', () => {
    localStorage.setItem(KEY, '{"version":9,"sessions":[')
    expect(loadData().sessions).toEqual([])
    expect(rescuedRaw()).toBe('{"version":9,"sessions":[')
  })
  it('avisa si no cabe', () => {
    Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage(10), configurable: true })
    expect(saveData(buildSeedData())).toBe(false)
  })
})

describe('normalize', () => {
  it('rellena los campos que falten', () => {
    const d = normalize({ version: 9, exercises: [], routines: [{ id: 'r', name: 'R' }], sessions: [{ id: 's', date: '2026-01-01' }], settings: {} } as never)
    expect(d.programs).toEqual([])
    expect(d.profile.pesoLog).toEqual([])
    expect(d.settings.creatineTaken).toEqual([])
    expect(d.routines[0].exerciseIds).toEqual([])
    expect(d.sessions[0].exercises).toEqual([])
  })
})

describe('copias', () => {
  it('ida y vuelta', () => {
    const d = buildSeedData()
    expect(parseBackup(JSON.stringify(d)).routines).toEqual(d.routines)
  })
  it('rechaza lo que no es una copia', () => {
    expect(() => parseBackup('{"hola":1}')).toThrow()
    expect(() => parseBackup(JSON.stringify({ ...buildSeedData(), version: 99 }))).toThrow(/más nueva/)
  })
  it('migra una copia v1', () => {
    const v1 = { version: 1, exercises: [{ id: 'mio', name: 'Mío', variants: [], primary: ['pecho'], secondary: [] }], routines: [{ id: 'push', name: 'PUSH', exerciseIds: ['mio'] }], sessions: [], settings: { creatineEnabled: true, creatineHour: '09:00', creatineTaken: [], restSeconds: 90 } }
    const d = parseBackup(JSON.stringify(v1))
    expect(d.version).toBe(CURRENT_VERSION)
    expect(d.exercises.find((e) => e.id === 'mio')!.primary).toEqual(['pecho_superior', 'pecho_inferior'])
    expect(d.programs).toHaveLength(1)
  })
})

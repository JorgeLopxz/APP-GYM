import type { AppData } from '../types'
import { todayKey } from './stats'

/**
 * Copias automáticas en IndexedDB: una por día, las últimas 10. Es un almacén
 * distinto de localStorage, así que sobrevive a un borrado por error, a una
 * importación equivocada o a unos datos corruptos.
 */

const DB = 'hierro-backups'
const STORE = 'daily'
const KEEP = 10

export interface BackupInfo {
  /** YYYY-MM-DD, con sufijo si se hizo antes de una operación delicada */
  id: string
  savedAt: number
  sessions: number
  routines: number
}

interface BackupRow extends BackupInfo {
  json: string
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const req = fn(tx.objectStore(STORE))
        tx.oncomplete = () => {
          db.close()
          resolve(req.result)
        }
        tx.onerror = tx.onabort = () => {
          db.close()
          reject(tx.error)
        }
      })
  )
}

const newestFirst = (a: BackupInfo, b: BackupInfo) => b.savedAt - a.savedAt

/** Guarda la copia de hoy (la sustituye si ya existe) y poda las viejas. */
export async function backupNow(data: AppData, suffix = ''): Promise<boolean> {
  try {
    const id = todayKey() + suffix
    // si la copia de hoy tenía bastante más, no se pisa: puede ser un borrado
    const prev = await run<BackupRow | undefined>('readonly', (s) => s.get(id))
    const finished = data.sessions.filter((s) => s.finished).length
    if (prev && prev.sessions > finished + 1) {
      await run('readwrite', (s) => s.put({ ...prev, id: `${id}-previa` }))
    }
    const row: BackupRow = {
      id,
      savedAt: Date.now(),
      sessions: finished,
      routines: data.routines.length,
      json: JSON.stringify(data)
    }
    await run('readwrite', (s) => s.put(row))
    const all = await run<BackupRow[]>('readonly', (s) => s.getAll())
    for (const old of all.sort(newestFirst).slice(KEEP)) {
      await run('readwrite', (s) => s.delete(old.id))
    }
    return true
  } catch {
    return false // sin IndexedDB (modo privado): quedan las copias manuales
  }
}

export async function listBackups(): Promise<BackupInfo[]> {
  try {
    const all = await run<BackupRow[]>('readonly', (s) => s.getAll())
    return all
      .sort(newestFirst)
      .map(({ id, savedAt, sessions, routines }) => ({ id, savedAt, sessions, routines }))
  } catch {
    return []
  }
}

export async function readBackup(id: string): Promise<string | null> {
  try {
    const row = await run<BackupRow | undefined>('readonly', (s) => s.get(id))
    return row?.json ?? null
  } catch {
    return null
  }
}

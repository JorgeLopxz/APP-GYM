import { useSyncExternalStore } from 'react'
import type { AppData, TrainingGoal } from '../types'
import { generateProgramAI } from './ai'
import {
  cleanProposal,
  coachCatalog,
  coachContext,
  daysAsked,
  isWholeReply,
  parseCoachReply,
  partialReply,
  wantsRoutine,
  type Proposal
} from './coach'
import { PUSH_SERVER } from './push'
import { uid } from './storage'

/**
 * Conversación con el entrenador. Vive fuera de React: si cierras la hoja a
 * mitad de respuesta, sigue llegando y te la encuentras al volver.
 */

export type Applied = 'saved' | 'updated' | 'started' | 'added'

export interface ChatMessage {
  id: string
  role: 'user' | 'coach'
  text: string
  suggestions?: string[]
  proposal?: Proposal
  /** Qué hiciste con la propuesta */
  applied?: Applied
  programId?: string
  /** No se pudo contestar: se ofrece reintentar */
  failed?: boolean
}

interface ChatState {
  messages: ChatMessage[]
  busy: boolean
  /** Texto que va llegando */
  streaming: string
  /** Ya escribió el texto y está montando la propuesta */
  building: boolean
}

const KEY = 'hierro-chat-v1'
const KEEP = 40
/** Mensajes anteriores que se mandan de contexto */
const HISTORY = 16
const TIMEOUT = 75000
/** Sin que llegue nada en este tiempo, la respuesta se da por cortada */
const STALL = 12000
/** Pausas antes de cada reintento: Google se satura a ratos y suele ser breve */
const RETRY_AFTER = [900, 2500]

function load(): ChatMessage[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list)
      ? list.filter((m) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'coach'))
      : []
  } catch {
    return []
  }
}

let state: ChatState = { messages: load(), busy: false, streaming: '', building: false }
let abort: AbortController | null = null
const listeners = new Set<() => void>()

function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch }
  if (patch.messages) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state.messages.slice(-KEEP)))
    } catch {
      // sin sitio: la charla dura lo que dure abierta la app
    }
  }
  listeners.forEach((l) => l())
}

export function useChat(): ChatState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => state
  )
}

export function patchMessage(id: string, patch: Partial<ChatMessage>) {
  set({ messages: state.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
}

export function clearChat() {
  stopCoach()
  abort = null
  set({ messages: [], streaming: '', building: false, busy: false })
}

export function stopCoach() {
  abort?.abort()
}

class CoachError extends Error {}

/** Historial para el modelo, con las propuestas que ya hizo. */
function history(): { role: 'user' | 'model'; text: string }[] {
  return state.messages
    .filter((m) => !m.failed)
    .slice(-HISTORY)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      text:
        m.text +
        (m.proposal ? `\n[Propuesta que enviaste: ${JSON.stringify(m.proposal)}]` : '') +
        (m.applied ? '\n[El usuario la aceptó]' : '')
    }))
}

async function readStream(res: Response, onText: (raw: string) => void): Promise<string> {
  if (!res.body) return res.text()
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stalled = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), STALL)
    })
    const next = await Promise.race([reader.read(), stalled]).finally(() => clearTimeout(timer))
    if (!next) {
      void reader.cancel().catch(() => {})
      break
    }
    const { done, value } = next
    if (done) break
    raw += decoder.decode(value, { stream: true })
    onText(raw)
  }
  return raw + decoder.decode()
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/** Pide la respuesta y, si el servidor falla o llega cortada, reintenta solo. */
async function ask(
  data: AppData,
  programId: string | undefined,
  signal: AbortSignal
): Promise<Omit<ChatMessage, 'id' | 'role'>> {
  let salvaged = ''
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= RETRY_AFTER.length
    const res = await request(data, programId, signal, attempt)
    if (res.status === 404) return legacy(data)
    if (res.status === 429) {
      throw new CoachError('Has llegado al límite de mensajes por ahora. Prueba en un rato.')
    }
    if (res.ok) {
      const raw = await readStream(res, (text) => {
        set({ streaming: partialReply(text), building: /"proposal"\s*:\s*\{/.test(text) })
      })
      if (isWholeReply(raw)) {
        const reply = parseCoachReply(raw, data)
        if (reply.reply || reply.proposal) {
          return { text: reply.reply, suggestions: reply.suggestions, proposal: reply.proposal }
        }
      }
      const partial = parseCoachReply(raw, data).reply
      if (partial.length > salvaged.length) salvaged = partial
    } else if (res.status < 500) {
      throw new CoachError('El entrenador no responde ahora mismo. Prueba en un momento.')
    }
    if (last) break
    await pause(RETRY_AFTER[attempt], signal)
    // parada por ti durante la espera: se conserva lo escrito
    signal.throwIfAborted()
    set({ streaming: '', building: false })
  }
  // media respuesta vale si al menos dice algo
  if (salvaged.length > 40) return { text: salvaged }
  throw new CoachError('El entrenador está saturado ahora mismo. Prueba en un momento.')
}

function request(
  data: AppData,
  programId: string | undefined,
  signal: AbortSignal,
  attempt: number
): Promise<Response> {
  return fetch(`${PUSH_SERVER}/coach`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      attempt,
      messages: history(),
      context: coachContext(data, { share: data.settings.coachShare !== false, programId }),
      catalog: coachCatalog(data)
    })
  })
}

/** Servidor sin `/coach` todavía: se aprovecha el generador de rutinas. */
async function legacy(data: AppData): Promise<Omit<ChatMessage, 'id' | 'role'>> {
  const asked = state.messages.filter((m) => m.role === 'user').map((m) => m.text)
  const last = asked[asked.length - 1] ?? ''
  if (!wantsRoutine(last)) {
    return {
      text: 'Para charlar de esto necesito el servidor nuevo, que aún no está desplegado. Mientras tanto sí puedo **montarte rutinas a medida**: cuéntame cuántos días entrenas, qué quieres priorizar y qué evitas.',
      suggestions: ['Hazme una rutina de 4 días', 'Rutina de 3 días de cuerpo entero']
    }
  }
  const program = data.programs[0]
  const all = asked.join(' ')
  const goal: TrainingGoal = /fuerza/i.test(all)
    ? 'fuerza'
    : /defini|grasa|perder/i.test(all)
      ? 'perdida'
      : 'hipertrofia'
  const days = [...asked].reverse().find((t) => /d[ií]as/i.test(t)) ?? last
  const share = data.settings.coachShare !== false
  const { program: made, routines } = await generateProgramAI(data, {
    goal,
    days: daysAsked(days, program?.dayIds.length ?? 4),
    experience: 'intermedio',
    notes: `Conversación con el usuario: ${asked.slice(-4).join(' / ')}${
      share ? `\nDatos del usuario:\n${coachContext(data).slice(0, 3500)}` : ''
    }`
  })
  const proposal = cleanProposal(
    {
      kind: 'program',
      name: made.name,
      goal,
      days: routines.map((r) => ({
        name: r.name,
        exercises: (r.items ?? []).map((i) => ({
          exerciseId: i.exerciseId,
          variant: i.variant,
          sets: i.targetSets?.length,
          reps: i.targetSets?.[0]?.reps
        }))
      }))
    },
    data
  )
  return {
    text: 'Te he montado esto con lo que me has contado. Si quieres otro enfoque, dime qué cambiarías y lo rehago.',
    suggestions: ['Con menos ejercicios por día', 'Más pierna', 'Evita los ejercicios de hombro'],
    proposal
  }
}

/** Envía un mensaje. Sin texto, reintenta contestar al último. */
export async function sendToCoach(
  text: string,
  data: AppData,
  programId?: string
): Promise<void> {
  if (state.busy) return
  const clean = text.trim()
  const messages = state.messages.filter((m) => !m.failed)
  if (clean) messages.push({ id: uid(), role: 'user', text: clean.slice(0, 2000) })
  if (messages.length === 0) return
  set({ messages, busy: true, streaming: '', building: false })

  const mine = new AbortController()
  abort = mine
  let timedOut = false
  const timer = window.setTimeout(() => {
    timedOut = true
    mine.abort()
  }, TIMEOUT)

  let answer: Omit<ChatMessage, 'id' | 'role'>
  try {
    answer = await ask(data, programId, mine.signal)
  } catch (e) {
    const partial = state.streaming
    if (mine.signal.aborted && !timedOut) {
      // la has parado tú: se queda lo que hubiera escrito
      answer = partial ? { text: partial } : { text: 'Respuesta cancelada.', failed: true }
    } else {
      answer = {
        failed: true,
        text:
          e instanceof CoachError
            ? e.message
            : timedOut
              ? 'Ha tardado demasiado. Prueba otra vez.'
              : navigator.onLine === false
                ? 'Sin conexión. El entrenador necesita internet; el resto de la app sigue funcionando.'
                : 'No se ha podido contactar con el entrenador.'
      }
    }
  } finally {
    clearTimeout(timer)
  }
  // si entre medias empezaste otra conversación, esta respuesta ya no pinta nada
  if (abort !== mine) return
  set({
    busy: false,
    streaming: '',
    building: false,
    messages: [...state.messages, { id: uid(), role: 'coach', ...answer }]
  })
}

import { useContext, useEffect, useState } from 'react'
import type { ExerciseDef, MuscleId } from '../types'
import { MUSCLE_NAMES } from '../types'
import { musclesFor } from '../lib/exercise'
import { BODIES, heatColor, REGION_MUSCLES, type BodyVariant } from './BodyMap'
import { ChromeContext } from './chrome'

/**
 * Miniatura del cuerpo con los músculos que trabaja un ejercicio (o un día
 * entero). Se pinta una vez en un canvas y se reutiliza como imagen: meter los
 * 130 KB de trazos en cada fila de una lista de 150 iría a tirones.
 */

type View = 'front' | 'back'
type Crop = 'torso' | 'muslo' | 'gemelo' | 'cuerpo'

const SIZE = 168

/** Centro horizontal de cada figura dentro del dibujo original. */
const CENTER = {
  M: { front: 364, back: 1083 },
  F: { front: 321, back: 1142 }
}

const CROPS: Record<Crop, { y: number; size: number }> = {
  torso: { y: 252, size: 500 },
  muslo: { y: 572, size: 470 },
  gemelo: { y: 860, size: 470 },
  cuerpo: { y: 70, size: 1330 }
}

const cache = new Map<string, string>()
const paths = new Map<string, Path2D>()

function path(d: string): Path2D {
  let p = paths.get(d)
  if (!p) {
    p = new Path2D(d)
    paths.set(d, p)
  }
  return p
}

function regionsOf(view: View, muscles: MuscleId[]): string[] {
  return Object.entries(REGION_MUSCLES)
    .filter(([key, list]) => key.startsWith(view) && list.some((m) => muscles.includes(m)))
    .map(([key]) => key.slice(view.length + 1))
}

const LEGS = new Set(['quadriceps', 'adductors', 'hamstring', 'gluteal'])

function frame(primary: MuscleId[], side?: View): { view: View; crop: Crop } {
  const front = regionsOf('front', primary)
  const back = regionsOf('back', primary)
  // el tríceps apenas asoma por delante
  const behind = back.length > front.length || (back.length === front.length && primary.includes('triceps'))
  const view: View = side ?? (behind ? 'back' : 'front')
  const shown = view === 'front' ? front : back
  const legs = shown.filter((r) => LEGS.has(r)).length
  const calves = shown.filter((r) => r === 'calves').length
  const torso = shown.length - legs - calves
  if (legs + calves > 0 && torso > 0) return { view, crop: 'cuerpo' }
  if (legs > 0) return { view, crop: 'muslo' }
  // el gemelo se ve mucho mejor por detrás
  if (calves > 0) return { view: 'back', crop: 'gemelo' }
  return { view, crop: 'torso' }
}

function paint(
  heat: Partial<Record<MuscleId, number>>,
  view: View,
  crop: Crop,
  sexo: 'M' | 'F',
  dark: boolean
): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const box = CROPS[crop]
  const k = SIZE / box.size
  ctx.setTransform(k, 0, 0, k, (box.size / 2 - CENTER[sexo][view]) * k, -box.y * k)
  const body: BodyVariant = sexo === 'F' ? BODIES.F : BODIES.M
  const rest = dark ? '#4a4a4e' : '#d8d8dd'
  for (const part of body[view]) {
    const muscles = REGION_MUSCLES[`${view}:${part.slug}`]
    const level = muscles ? Math.max(0, ...muscles.map((m) => heat[m] ?? 0)) : 0
    ctx.fillStyle = level > 0 ? heatColor(level) : rest
    for (const d of part.paths) ctx.fill(path(d))
  }
  return canvas.toDataURL('image/png')
}

// la primera vez se pinta en tandas cortas, para no congelar una lista larga
let queue: (() => void)[] = []
let scheduled = false
function enqueue(job: () => void) {
  queue.push(job)
  if (scheduled) return
  scheduled = true
  const run = () => {
    const t0 = performance.now()
    while (queue.length && performance.now() - t0 < 8) queue.shift()!()
    scheduled = queue.length > 0
    if (scheduled) setTimeout(run, 16)
  }
  setTimeout(run, 0)
}

const darkQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null

function useDark(): boolean {
  const [dark, setDark] = useState(() => darkQuery?.matches ?? false)
  useEffect(() => {
    const on = () => setDark(darkQuery?.matches ?? false)
    darkQuery?.addEventListener('change', on)
    return () => darkQuery?.removeEventListener('change', on)
  }, [])
  return dark
}

function Thumb(props: {
  heat: Partial<Record<MuscleId, number>>
  primary: MuscleId[]
  view?: View
  crop?: Crop
  className?: string
  label?: string
}) {
  const { sexo = 'M' } = useContext(ChromeContext)
  const dark = useDark()
  const auto = frame(props.primary)
  const view = props.view ?? auto.view
  const crop = props.crop ?? auto.crop
  const key = [
    sexo,
    dark ? 1 : 0,
    view,
    crop,
    ...Object.entries(props.heat)
      .map(([m, v]) => `${m}:${Math.round((v ?? 0) * 10)}`)
      .sort()
  ].join(',')
  const [, repaint] = useState(0)
  const src = cache.get(key)

  useEffect(() => {
    if (cache.has(key)) return
    let alive = true
    enqueue(() => {
      if (!alive) return
      if (!cache.has(key)) cache.set(key, paint(props.heat, view, crop, sexo, dark))
      repaint((n) => n + 1)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return (
    <span className={`thumb ${props.className ?? ''}`} role={props.label ? 'img' : undefined} aria-label={props.label}>
      {src && <img src={src} alt="" draggable={false} />}
    </span>
  )
}

/** Un ejercicio: principales en rojo intenso, secundarios más claro. */
export function MuscleThumb(props: { def: ExerciseDef; variant?: string; className?: string }) {
  const { primary, secondary } = musclesFor(props.def, props.variant)
  const heat: Partial<Record<MuscleId, number>> = {}
  for (const m of secondary) heat[m] = 0.22
  for (const m of primary) heat[m] = 0.8
  return <Thumb heat={heat} primary={primary} className={props.className} />
}

/** Reparto de series por músculo (0..1), de cuerpo entero por las dos caras. */
export function BodyThumb(props: {
  heat: Partial<Record<MuscleId, number>>
  className?: string
}) {
  const top = Object.entries(props.heat)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, 4)
    .map(([m]) => MUSCLE_NAMES[m as MuscleId])
  return (
    <span
      className={`body-thumb ${props.className ?? ''}`}
      role="img"
      aria-label={top.length ? `Músculos: ${top.join(', ')}` : 'Sin músculos trabajados'}
    >
      <Thumb heat={props.heat} primary={[]} view="front" crop="cuerpo" />
      <Thumb heat={props.heat} primary={[]} view="back" crop="cuerpo" />
    </span>
  )
}

/** Miniatura de un día de rutina: la cara que más trabaja. */
export function DayThumb(props: { heat: Partial<Record<MuscleId, number>>; className?: string }) {
  const hot = (Object.keys(props.heat) as MuscleId[]).filter((m) => (props.heat[m] ?? 0) >= 0.5)
  const weight = (view: View) =>
    Object.entries(REGION_MUSCLES)
      .filter(([key]) => key.startsWith(view))
      .reduce((n, [, list]) => n + Math.max(0, ...list.map((m) => props.heat[m] ?? 0)), 0)
  const { view, crop } = frame(hot, weight('back') > weight('front') ? 'back' : 'front')
  return <Thumb heat={props.heat} primary={hot} view={view} crop={crop} className={props.className} />
}

/** Series por músculo de una lista de ejercicios, normalizadas a 0..1. */
export function heatOf(
  list: { def: ExerciseDef | undefined; variant?: string; sets: number }[]
): Partial<Record<MuscleId, number>> {
  const raw: Partial<Record<MuscleId, number>> = {}
  for (const { def, variant, sets } of list) {
    if (!def || sets <= 0) continue
    const m = musclesFor(def, variant)
    for (const id of m.primary) raw[id] = (raw[id] ?? 0) + sets
    for (const id of m.secondary) raw[id] = (raw[id] ?? 0) + sets * 0.5
  }
  const max = Math.max(1, ...Object.values(raw).map((v) => v ?? 0))
  const out: Partial<Record<MuscleId, number>> = {}
  for (const [id, v] of Object.entries(raw)) out[id as MuscleId] = Math.round(((v ?? 0) / max) * 10) / 10
  return out
}

import { useState } from 'react'
import { Check, ChevronDown, Play } from 'lucide-react'
import type { AppData, Update } from '../../types'
import { GOAL_LABEL } from '../../types'
import {
  addToActive,
  applyToProgram,
  newExercises,
  saveAsNew,
  startProposed,
  type ProposedDay,
  type ProposedExercise,
  type Proposal
} from '../../lib/coach'
import { patchMessage, type Applied, type ChatMessage } from '../../lib/coachChat'
import { fmtWeight, getExercise } from '../../lib/stats'
import { toast } from '../../components/dialogs'
import { DayThumb, heatOf, MuscleThumb } from '../../components/MuscleThumb'

const DONE: Record<Applied, string> = {
  saved: 'Guardada en tus rutinas',
  updated: 'Cambios aplicados',
  started: 'Entreno empezado',
  added: 'Añadido a tu entreno'
}

function restLabel(sec: number): string {
  return sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec} s`
}

/** Rutina o entreno que propone el entrenador, con botones para usarlo. */
export function ProposalCard(props: {
  message: ChatMessage
  proposal: Proposal
  data: AppData
  update: Update
  onOpenProgram: (programId: string) => void
  onStarted: () => void
}) {
  const { message, proposal: p, data, update, onOpenProgram, onStarted } = props
  const target = data.programs.find((x) => x.id === p.programId)
  const active = data.sessions.some((s) => !s.finished)
  const workout = p.kind === 'workout'
  const savedId =
    message.programId && data.programs.some((x) => x.id === message.programId)
      ? message.programId
      : undefined

  const done = (applied: Applied, programId?: string) =>
    patchMessage(message.id, { applied, programId })

  /** Aplica un cambio y ofrece deshacerlo. */
  const commit = (next: AppData, applied: Applied, programId?: string) => {
    const before = { routines: data.routines, programs: data.programs }
    update(() => next)
    done(applied, programId)
    toast(DONE[applied], {
      action: {
        label: 'Deshacer',
        run: () => {
          update((d) => ({ ...d, ...before }))
          patchMessage(message.id, { applied: undefined, programId: undefined })
        }
      }
    })
  }

  const save = () => {
    const { data: next, programId } = saveAsNew(data, p)
    commit(next, 'saved', programId)
  }

  const start = () => {
    update((d) => startProposed(d, p))
    done('started')
    onStarted()
  }

  const total = p.days.reduce((n, d) => n + d.exercises.reduce((a, e) => a + e.sets, 0), 0)

  return (
    <article className="proposal" aria-label={`Propuesta: ${p.name}`}>
      <header className="proposal-head">
        <span className="proposal-kicker">
          {workout ? 'Entreno de hoy' : target ? 'Cambios en tu rutina' : 'Rutina nueva'}
        </span>
        <h3 className="proposal-title">{p.name}</h3>
        <p className="proposal-meta">
          {[
            workout ? '' : `${p.days.length} ${p.days.length === 1 ? 'día' : 'días'}`,
            `${total} series${workout ? '' : ' a la semana'}`,
            p.goal ? GOAL_LABEL[p.goal] : ''
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </header>

      {p.days.map((day, i) => (
        <Day key={i} day={day} data={data} startOpen={p.days.length === 1} />
      ))}

      <footer className="proposal-actions">
        {message.applied && (
          <p className="proposal-done" role="status">
            <Check size={17} strokeWidth={3} aria-hidden="true" />
            {DONE[message.applied]}
          </p>
        )}
        {!message.applied && workout && (
          <>
            {active ? (
              <button
                type="button"
                className="btn btn-filled btn-block"
                onClick={() => {
                  update((d) => addToActive(d, p))
                  done('added')
                  onStarted()
                }}
              >
                Añadir a mi entreno
              </button>
            ) : (
              <button type="button" className="btn btn-filled btn-block" onClick={start}>
                <Play size={16} strokeWidth={2.4} fill="currentColor" />
                Empezar ahora
              </button>
            )}
            <button type="button" className="btn btn-plain btn-block" onClick={save}>
              Guardar como rutina
            </button>
          </>
        )}
        {!message.applied && !workout && target && (
          <>
            <button
              type="button"
              className="btn btn-filled btn-block"
              onClick={() => commit(applyToProgram(data, p), 'updated', target.id)}
            >
              Aplicar a «{target.name}»
            </button>
            <button type="button" className="btn btn-plain btn-block" onClick={save}>
              Guardar como rutina nueva
            </button>
          </>
        )}
        {!message.applied && !workout && !target && (
          <button type="button" className="btn btn-filled btn-block" onClick={save}>
            Guardar rutina
          </button>
        )}
        {message.applied && savedId && (
          <button
            type="button"
            className="btn btn-gray btn-block"
            onClick={() => onOpenProgram(savedId)}
          >
            Ver rutina
          </button>
        )}
      </footer>
    </article>
  )
}

function Day(props: { day: ProposedDay; data: AppData; startOpen: boolean }) {
  const { day, data, startOpen } = props
  const [open, setOpen] = useState(startOpen)
  const fresh = newExercises(data, day)
  const sets = day.exercises.reduce((n, e) => n + e.sets, 0)
  const heat = heatOf(
    day.exercises.map((e) => ({
      def: getExercise(data, e.exerciseId),
      variant: e.variant,
      sets: e.sets
    }))
  )
  return (
    <div className="proposal-day">
      <button
        type="button"
        className="proposal-day-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <DayThumb heat={heat} />
        <span className="row-text">
          <span className="row-title">{day.name}</span>
          <span className="row-sub">
            {day.exercises.length} {day.exercises.length === 1 ? 'ejercicio' : 'ejercicios'} · {sets}{' '}
            {sets === 1 ? 'serie' : 'series'}
          </span>
        </span>
        <ChevronDown
          className={`disclosure ${open ? 'is-open' : ''}`}
          size={18}
          strokeWidth={2.4}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ul className="proposal-list">
          {day.exercises.map((e, i) => (
            <Exercise key={i} item={e} data={data} fresh={fresh.has(e.exerciseId)} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Exercise(props: { item: ProposedExercise; data: AppData; fresh: boolean }) {
  const { item: e, data, fresh } = props
  const def = getExercise(data, e.exerciseId)
  if (!def) return null
  return (
    <li className="proposal-ex">
      <MuscleThumb def={def} variant={e.variant} />
      <span className="row-text">
        <span className="proposal-ex-name">
          {def.name}
          {fresh && <span className="badge">Nuevo</span>}
        </span>
        <span className="row-sub">
          {[e.variant, e.restSec ? `descanso ${restLabel(e.restSec)}` : ''].filter(Boolean).join(' · ')}
        </span>
        {e.note && <span className="proposal-note">{e.note}</span>}
      </span>
      <span className="proposal-sets">
        {e.sets} × {e.reps}
        {e.weight ? <span>{fmtWeight(e.weight)} kg</span> : null}
      </span>
    </li>
  )
}

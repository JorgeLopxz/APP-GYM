import { useCallback, useContext, useMemo, useState } from 'react'
import {
  CalendarPlus,
  Check,
  ChevronLeft,
  Dumbbell,
  Flame,
  MessageCircle,
  Pencil,
  Pill,
  Play,
  Plus,
  Sparkles
} from 'lucide-react'
import type { AppData, Program, Routine, Update } from '../types'
import { GOAL_LABEL } from '../types'
import { getRoutineItems, logLabel } from '../lib/exercise'
import { starters } from '../lib/coach'
import {
  creatineStreak,
  finishedSessions,
  fmtRelative,
  getExercise,
  prEvents,
  todayKey,
  weeklyGoal,
  weekStart,
  weekStreak,
  weekSummary
} from '../lib/stats'
import { EmptyState, PageHeader, Row, Section, Segmented, Sheet } from '../components/ui'
import { AvatarButton, ChromeContext, CoachButton, useBackGesture } from '../components/chrome'
import { confirmDialog } from '../components/dialogs'
import { BodyThumb, DayThumb, heatOf, MuscleThumb } from '../components/MuscleThumb'
import {
  ActiveSession,
  lastBrandFor,
  prefillFor,
  startFreeSession,
  startSession
} from './workout/ActiveSession'
import { ProgramEditor, RoutineEditor } from './workout/Editors'
import { AssistantSheet } from './workout/AssistantSheet'

type NavAnim = 'push' | 'pop' | null

// ---------------------------------------------------------------------------
// Entreno: hoy → rutina semanal (días) → sesión activa
// ---------------------------------------------------------------------------

export function WorkoutView(props: {
  data: AppData
  update: Update
  programId: string | null
  setProgramId: (id: string | null) => void
}) {
  const { data, update, programId, setProgramId } = props
  const [anim, setAnim] = useState<NavAnim>(null)
  const back = useCallback(() => {
    setAnim('pop')
    setProgramId(null)
  }, [setProgramId])

  const active = data.sessions.find((s) => !s.finished)
  if (active) return <ActiveSession data={data} session={active} update={update} />

  const program = data.programs.find((p) => p.id === programId)
  if (program) {
    return <ProgramDetail data={data} program={program} update={update} anim={anim} onBack={back} />
  }
  return (
    <TodayView
      data={data}
      update={update}
      anim={anim}
      onOpen={(id) => {
        setAnim('push')
        setProgramId(id)
      }}
    />
  )
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Reparto de músculos de uno o varios días de rutina. */
function routineHeat(data: AppData, routines: Routine[]) {
  return heatOf(
    routines.flatMap((r) =>
      getRoutineItems(data, r).map((item) => ({
        def: getExercise(data, item.exerciseId),
        variant: item.variant,
        sets: item.targetSets?.length || 3
      }))
    )
  )
}

const DOW = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/** Cómo va la semana: días entrenados, objetivo, trabajo y racha. */
function WeekCard({ data, update }: { data: AppData; update: Update }) {
  const [editing, setEditing] = useState(false)
  const week = weekSummary(data, 0)
  const goal = weeklyGoal(data)
  const streak = weekStreak(data, goal)
  const today = (new Date().getDay() + 6) % 7
  const n = week.sessions.length
  const exercises = new Set(week.sessions.flatMap((s) => s.exercises.map((l) => l.exerciseId))).size
  const records = useMemo(
    () => prEvents(data).filter((e) => new Date(e.date) >= weekStart(0)).length,
    [data]
  )
  const stats = [
    { value: week.sets, label: week.sets === 1 ? 'serie' : 'series' },
    { value: exercises, label: exercises === 1 ? 'ejercicio' : 'ejercicios' },
    { value: records, label: records === 1 ? 'récord' : 'récords' }
  ]

  return (
    <section className="group week-card" aria-label="Esta semana">
      <button
        type="button"
        className="week-head"
        onClick={() => setEditing(true)}
        aria-label={`Esta semana: ${n} de ${goal} entrenos. Cambiar objetivo`}
      >
        <span className="week-title">Esta semana</span>
        <span className="week-count">
          <strong>{n}</strong> de {goal}
        </span>
        {streak > 0 && (
          <span className="week-streak">
            <Flame size={15} strokeWidth={2.4} aria-hidden="true" />
            {streak} {streak === 1 ? 'semana' : 'semanas'}
          </span>
        )}
      </button>
      <div className="week-strip" aria-hidden="true">
        {DOW.map((d, i) => (
          <span
            key={d}
            className={`week-day ${week.days[i] ? 'is-on' : ''} ${i === today ? 'is-today' : ''} ${i > today ? 'is-future' : ''}`}
          >
            <span>{d}</span>
            <i>{week.days[i] && <Check size={16} strokeWidth={3.2} />}</i>
          </span>
        ))}
      </div>
      {n > 0 && (
        <div className="week-stats">
          {stats.map((s) => (
            <span key={s.label}>
              <strong>{s.value}</strong> {s.label}
            </span>
          ))}
        </div>
      )}

      {editing && (
        <Sheet onClose={() => setEditing(false)} title="Objetivo semanal">
          <Section
            bare
            footer="Entrenos por semana que te propones. Con él se cuenta tu racha de semanas seguidas."
          >
            <Segmented
              ariaLabel="Entrenos por semana"
              value={String(goal)}
              onChange={(v) =>
                update((d) => ({ ...d, settings: { ...d.settings, weeklyGoal: Number(v) } }))
              }
              options={[1, 2, 3, 4, 5, 6, 7].map((x) => ({ value: String(x), label: String(x) }))}
            />
          </Section>
        </Sheet>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Inicio: la semana, la creatina, tus rutinas y el entrenador
// ---------------------------------------------------------------------------

function TodayView(props: {
  data: AppData
  update: Update
  anim: NavAnim
  onOpen: (programId: string) => void
}) {
  const { data, update, anim, onOpen } = props
  const [creating, setCreating] = useState<false | 'choose' | 'manual' | 'ai'>(false)
  const { openCoach } = useContext(ChromeContext)
  const nombre = data.profile.nombre?.trim().split(/\s+/)[0]
  const today = capitalize(
    new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
  )

  return (
    <div className={`view ${anim === 'pop' ? 'pop-in' : ''}`}>
      <PageHeader
        title={nombre ? `Hola, ${nombre}` : 'Entreno'}
        compactTitle="Entreno"
        subtitle={today}
        trailing={
          <>
            <CoachButton />
            <AvatarButton />
          </>
        }
      />

      <WeekCard data={data} update={update} />

      <CreatineRow data={data} update={update} />

      <Section
        title="Rutinas semanales"
        action={
          data.programs.length > 0 ? (
            <button type="button" className="btn btn-plain" onClick={() => setCreating('choose')}>
              Nueva
            </button>
          ) : undefined
        }
      >
        {data.programs.map((p) => (
          <Row
            key={p.id}
            thumb={
              <BodyThumb
                heat={routineHeat(
                  data,
                  p.dayIds
                    .map((id) => data.routines.find((r) => r.id === id))
                    .filter((r): r is Routine => !!r)
                )}
              />
            }
            title={p.name}
            subtitle={[
              `${p.dayIds.length} ${p.dayIds.length === 1 ? 'día' : 'días'}`,
              p.goal ? GOAL_LABEL[p.goal] : '',
              p.ai ? 'Entrenador' : ''
            ]
              .filter(Boolean)
              .join(' · ')}
            chevron
            onClick={() => onOpen(p.id)}
          />
        ))}
        {data.programs.length === 0 && (
          <EmptyState
            icon={<Dumbbell size={28} />}
            title="Sin rutinas todavía"
            action={
              <button type="button" className="btn btn-filled" onClick={() => setCreating('choose')}>
                <Plus size={18} strokeWidth={2.6} />
                Crear rutina
              </button>
            }
          >
            Monta tu semana a mano o cuéntale al entrenador qué quieres y te la prepara.
          </EmptyState>
        )}
      </Section>

      <Section title="Entrenador" bare>
        <div className="chip-scroll" data-no-drag>
          {starters(data).map((s) => (
            <button key={s} type="button" className="prompt-card" onClick={() => openCoach({ send: s })}>
              <MessageCircle size={18} strokeWidth={2.3} aria-hidden="true" />
              <span>{s}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section>
        <Row
          icon={<Dumbbell />}
          tone="gray"
          title="Entreno libre"
          subtitle="Sin rutina: añade ejercicios sobre la marcha"
          onClick={async () => {
            const ok = await confirmDialog({
              title: '¿Empezar un entreno libre?',
              message: 'Vas añadiendo ejercicios; cada uno llega con tus últimas marcas.',
              confirm: 'Empezar'
            })
            if (ok) startFreeSession(update)
          }}
        />
      </Section>

      {creating === 'choose' && (
        <Sheet onClose={() => setCreating(false)} title="Nueva rutina semanal">
          <Section>
            <Row
              icon={<MessageCircle />}
              title="Hablando con el entrenador"
              subtitle="Le cuentas qué quieres y la ajustáis juntos"
              chevron
              onClick={() => {
                setCreating(false)
                openCoach()
              }}
            />
            <Row
              icon={<Sparkles />}
              tone="gray"
              title="Asistente guiado"
              subtitle="Tres preguntas; también funciona sin conexión"
              chevron
              onClick={() => setCreating('ai')}
            />
            <Row
              icon={<Pencil />}
              tone="gray"
              title="A mano"
              subtitle="La montas tú, día a día"
              chevron
              onClick={() => setCreating('manual')}
            />
          </Section>
        </Sheet>
      )}
      {creating === 'manual' && (
        <ProgramEditor
          data={data}
          program={null}
          update={update}
          onClose={() => setCreating(false)}
          onCreated={onOpen}
        />
      )}
      {creating === 'ai' && (
        <AssistantSheet data={data} update={update} onClose={() => setCreating(false)} onCreated={onOpen} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Rutina semanal: sus días
// ---------------------------------------------------------------------------

function ProgramDetail(props: {
  data: AppData
  program: Program
  update: Update
  anim: NavAnim
  onBack: () => void
}) {
  const { data, program, update, anim, onBack } = props
  const [editing, setEditing] = useState<Routine | null>(null)
  const [confirming, setConfirming] = useState<Routine | null>(null)
  const [editingProgram, setEditingProgram] = useState(false)
  useBackGesture(onBack)

  const days = program.dayIds
    .map((id) => data.routines.find((r) => r.id === id))
    .filter((r): r is Routine => !!r)

  const lastDone = (routineId: string): string | null => {
    const done = finishedSessions(data).filter((s) => s.routineId === routineId)
    return done.length > 0 ? done[done.length - 1].date : null
  }

  return (
    <div className={`view ${anim === 'push' ? 'push-in' : ''}`}>
      <PageHeader
        title={program.name}
        subtitle={[
          `${days.length} ${days.length === 1 ? 'día' : 'días'} por semana`,
          program.goal ? GOAL_LABEL[program.goal] : ''
        ]
          .filter(Boolean)
          .join(' · ')}
        leading={
          <button type="button" className="glass-btn" onClick={onBack} aria-label="Volver a Entreno">
            <ChevronLeft size={24} strokeWidth={2.4} />
          </button>
        }
        trailing={
          <>
            <CoachButton programId={program.id} />
            <button type="button" className="glass-btn is-text" onClick={() => setEditingProgram(true)}>
              Editar
            </button>
          </>
        }
      />

      <Section
        title="Días"
        footer={days.length > 0 ? 'Toca un día para empezarlo. Con el lápiz cambias sus ejercicios.' : undefined}
      >
        {days.map((routine) => {
          const last = lastDone(routine.id)
          const n = getRoutineItems(data, routine).length
          return (
            <div key={routine.id} className="row pick-row has-thumb is-tall">
              <button type="button" className="pick-main" onClick={() => setConfirming(routine)}>
                <DayThumb heat={routineHeat(data, [routine])} className="is-lg" />
                <span className="row-text">
                  <span className="row-title">
                    {routine.name}
                  </span>
                  <span className="row-sub">
                    {n} {n === 1 ? 'ejercicio' : 'ejercicios'} · {last ? fmtRelative(last) : 'sin estrenar'}
                  </span>
                </span>
                <Play className="row-play" size={16} strokeWidth={2.4} fill="currentColor" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="row-action"
                onClick={() => setEditing(routine)}
                aria-label={`Editar ${routine.name}`}
              >
                <Pencil size={20} strokeWidth={2.2} />
              </button>
            </div>
          )
        })}
        {days.length === 0 && (
          <EmptyState
            icon={<CalendarPlus size={28} />}
            title="Sin días"
            action={
              <button type="button" className="btn btn-tinted" onClick={() => setEditingProgram(true)}>
                Añadir días
              </button>
            }
          >
            Esta rutina semanal aún no tiene días.
          </EmptyState>
        )}
      </Section>

      {editingProgram && (
        <ProgramEditor data={data} program={program} update={update} onClose={() => setEditingProgram(false)} />
      )}
      {editing && (
        <RoutineEditor data={data} routine={editing} update={update} onClose={() => setEditing(null)} />
      )}
      {confirming && (
        <ConfirmStartSheet
          data={data}
          routine={confirming}
          onClose={() => setConfirming(null)}
          onStart={() => {
            startSession(data, update, confirming)
            setConfirming(null)
          }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Confirmación antes de empezar
// ---------------------------------------------------------------------------

function ConfirmStartSheet(props: {
  data: AppData
  routine: Routine
  onClose: () => void
  onStart: () => void
}) {
  const { data, routine, onClose, onStart } = props
  const items = getRoutineItems(data, routine)
  return (
    <Sheet onClose={onClose} title={routine.name}>
      <BodyThumb heat={routineHeat(data, [routine])} className="finish-body" />
      <p className="sheet-lead">
        Empiezas con tus marcas de la última vez para cada variante y marca: solo tienes que marcar cada serie como hecha o corregir lo que cambie.
      </p>
      <Section title={`${items.length} ${items.length === 1 ? 'ejercicio' : 'ejercicios'}`}>
        {items.map((item, i) => {
          const def = getExercise(data, item.exerciseId)
          if (!def) return null
          const brand = item.brand ?? lastBrandFor(data, item.exerciseId, item.variant)
          const sets = prefillFor(data, item.exerciseId, item.variant, brand, item.targetSets).length
          return (
            <Row
              key={i}
              thumb={<MuscleThumb def={def} variant={item.variant} />}
              title={def.name}
              subtitle={logLabel(item.variant, brand) || undefined}
              detail={sets > 0 ? `${sets} ${sets === 1 ? 'serie' : 'series'}` : undefined}
            />
          )
        })}
      </Section>
      <div className="sheet-cta">
        <button type="button" className="btn btn-filled btn-lg btn-block" onClick={onStart}>
          <Play size={18} strokeWidth={2.4} fill="currentColor" />
          Empezar entreno
        </button>
      </div>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Creatina de hoy
// ---------------------------------------------------------------------------

function CreatineRow({ data, update }: { data: AppData; update: Update }) {
  const { settings } = data
  if (!settings.creatineEnabled) return null
  const taken = settings.creatineTaken.includes(todayKey())
  const streak = creatineStreak(settings.creatineTaken)

  const toggle = () =>
    // todayKey se calcula AL PULSAR: si dejas la app abierta y tocas pasada
    // la medianoche, debe marcar el día correcto
    update((d) => {
      const t = todayKey()
      const has = d.settings.creatineTaken.includes(t)
      return {
        ...d,
        settings: {
          ...d.settings,
          creatineTaken: has
            ? d.settings.creatineTaken.filter((x) => x !== t)
            : [...d.settings.creatineTaken, t]
        }
      }
    })

  return (
    <div className="group">
      <Row
        icon={<Pill />}
        tone={taken ? 'green' : 'tint'}
        title="Creatina"
        subtitle={
          taken
            ? streak > 1
              ? `Tomada · ${streak} días seguidos`
              : 'Tomada hoy'
            : `Pendiente · aviso a las ${settings.creatineHour}`
        }
        accessory={
          <button
            type="button"
            className={`check-circle ${taken ? 'is-on' : ''}`}
            onClick={toggle}
            aria-pressed={taken}
            aria-label={taken ? 'Desmarcar la creatina de hoy' : 'Marcar la creatina como tomada'}
          >
            <Check size={18} strokeWidth={3} />
          </button>
        }
      />
    </div>
  )
}

import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import type { AppData } from '../types'
import { logLabel } from '../lib/exercise'
import {
  finishedSessions,
  fmtPR,
  fmtRelative,
  getExercise,
  prEvents,
  todayKey,
  weeklyGoal,
  weekStart,
  weekStreak,
  weekSummary,
  workingSets,
  type PREvent
} from '../lib/stats'
import { ActivityGrid, BarChart } from '../components/charts'
import { EmptyState, Row, Section, Segmented } from '../components/ui'
import { MuscleThumb } from '../components/MuscleThumb'

const WEEKS = 12
const ACTIVITY_WEEKS = 18

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

type Metric = 'sets' | 'sessions'

/** Vista general: constancia, trabajo por semana y récords. */
export function ProgressOverview(props: {
  data: AppData
  onOpen: (e: Pick<PREvent, 'exerciseId' | 'variant' | 'brand'>) => void
}) {
  const { data, onOpen } = props
  const [metric, setMetric] = useState<Metric>('sets')

  const weeks = useMemo(
    () => Array.from({ length: WEEKS }, (_, i) => weekSummary(data, i - WEEKS + 1)),
    [data]
  )
  const sessions = finishedSessions(data)
  const records = useMemo(() => [...prEvents(data)].reverse(), [data])

  const activity = useMemo(() => {
    const raw = new Map<string, number>()
    for (const s of sessions) {
      const sets = s.exercises.reduce((n, l) => n + workingSets(l.sets).length, 0)
      const key = todayKey(new Date(s.date))
      raw.set(key, (raw.get(key) ?? 0) + sets)
    }
    const max = Math.max(1, ...raw.values())
    return new Map([...raw].map(([k, v]) => [k, Math.max(0.05, v / max)]))
  }, [sessions])

  if (sessions.length === 0) {
    return (
      <div className="group">
        <EmptyState icon={<TrendingUp size={28} />} title="Aún sin datos">
          Termina tu primer entreno y aquí verás tu constancia, tu trabajo por semana y tus récords.
        </EmptyState>
      </div>
    )
  }

  const goal = weeklyGoal(data)
  const streak = weekStreak(data, goal)
  const monthAgo = Date.now() - 30 * 86400000
  const lastMonth = sessions.filter((s) => new Date(s.date).getTime() >= monthAgo).length
  const monthRecords = records.filter((r) => new Date(r.date).getTime() >= monthAgo).length

  const tiles = [
    { value: lastMonth, label: lastMonth === 1 ? 'entreno' : 'entrenos', sub: 'últimos 30 días' },
    { value: streak, label: streak === 1 ? 'semana' : 'semanas', sub: 'seguidas' },
    { value: monthRecords, label: monthRecords === 1 ? 'récord' : 'récords', sub: 'últimos 30 días' }
  ]

  const points = weeks.map((w) => ({
    label:
      w.offset === 0
        ? 'Esta semana'
        : w.start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }),
    value: metric === 'sessions' ? w.sessions.length : w[metric],
    detail:
      metric === 'sessions'
        ? `${w.sets} series`
        : `${w.sessions.length} ${w.sessions.length === 1 ? 'entreno' : 'entrenos'}`
  }))
  const format = (v: number) =>
    metric === 'sets'
      ? `${v} ${v === 1 ? 'serie' : 'series'}`
      : `${v} ${v === 1 ? 'entreno' : 'entrenos'}`

  return (
    <div className="split">
      <div className="stack">
        <div className="finish-stats">
          {tiles.map((t, i) => (
            <div key={i} className="finish-stat">
              <span className="finish-stat-value">{t.value}</span>
              <span className="finish-stat-label is-strong">{t.label}</span>
              <span className="finish-stat-label">{t.sub}</span>
            </div>
          ))}
        </div>
        <Section title="Por semana" bare>
          <Segmented
            ariaLabel="Qué medir por semana"
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'sets', label: 'Series' },
              { value: 'sessions', label: 'Entrenos' }
            ]}
          />
          <BarChart
            points={points}
            format={format}
            ariaLabel={`${metric === 'sets' ? 'Series' : 'Entrenos'} de las últimas ${WEEKS} semanas`}
          />
        </Section>
      </div>

      <div className="stack">
        <Section title="Constancia" bare>
          <ActivityGrid
            days={activity}
            weeks={ACTIVITY_WEEKS}
            start={weekStart(1 - ACTIVITY_WEEKS)}
            keyOf={todayKey}
            ariaLabel={`Días entrenados en las últimas ${ACTIVITY_WEEKS} semanas`}
          />
        </Section>
        <Section title="Récords recientes">
          {records.slice(0, 8).map((r, i) => {
            const def = getExercise(data, r.exerciseId)
            if (!def) return null
            const label = logLabel(r.variant, r.brand)
            return (
              <Row
                key={i}
                thumb={<MuscleThumb def={def} variant={r.variant} />}
                title={def.name}
                subtitle={label ? `${label} · ${fmtRelative(r.date)}` : capitalize(fmtRelative(r.date))}
                detail={
                  <span className="record">
                    <strong>{fmtPR(r.kind, r.value, def.bodyweight)}</strong>
                    <span>
                      {r.kind === 'e1rm' ? 'RM est. ' : ''}antes {fmtPR(r.kind, r.before, def.bodyweight)}
                    </span>
                  </span>
                }
                onClick={() => onOpen(r)}
              />
            )
          })}
          {records.length === 0 && (
            <EmptyState icon={<TrendingUp size={26} />} title="Sin récords todavía">
              La primera vez que haces un ejercicio fija la marca; a partir de ahí, a batirla.
            </EmptyState>
          )}
        </Section>
      </div>
    </div>
  )
}

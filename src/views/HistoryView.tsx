import { useMemo, useState } from 'react'
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RotateCcw,
  Trash2,
  Trophy
} from 'lucide-react'
import type { AppData, Session, Update } from '../types'
import { logLabel } from '../lib/exercise'
import {
  fmtSet,
  getExercise,
  prEvents,
  sessionSetCount,
  workingSets
} from '../lib/stats'
import { EmptyState, PageHeader, Row, Section } from '../components/ui'
import { AvatarButton } from '../components/chrome'
import { confirmDialog, toast } from '../components/dialogs'
import { DayThumb, heatOf } from '../components/MuscleThumb'
import { repeatSession } from './workout/ActiveSession'

const DOW = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// ---------------------------------------------------------------------------
// Calendario mensual: qué días has entrenado
// ---------------------------------------------------------------------------

function MonthCalendar(props: { data: AppData; onPickDay: (sessionId: string) => void }) {
  const { data, onPickDay } = props
  const [offset, setOffset] = useState(0)
  // dos entrenos el mismo día: cada toque abre el siguiente
  const [turn, setTurn] = useState<{ day: number; i: number }>({ day: 0, i: 0 })

  const now = new Date()
  const month = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const year = month.getFullYear()
  const m = month.getMonth()
  const daysInMonth = new Date(year, m + 1, 0).getDate()
  const firstDow = (month.getDay() + 6) % 7 // 0 = lunes

  const byDay = new Map<number, string[]>()
  let monthCount = 0
  for (const s of data.sessions) {
    if (!s.finished) continue
    const d = new Date(s.date)
    if (d.getFullYear() !== year || d.getMonth() !== m) continue
    monthCount++
    byDay.set(d.getDate(), [...(byDay.get(d.getDate()) ?? []), s.id])
  }

  const label = capitalize(month.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))
  const isToday = (day: number) => offset === 0 && day === now.getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1)
  ]

  return (
    <div className="calendar">
      <div className="cal-head">
        <span className="cal-title" aria-live="polite">
          {label}
        </span>
        <div className="cal-nav">
          <button type="button" className="circle-btn" onClick={() => setOffset((o) => o - 1)} aria-label="Mes anterior">
            <ChevronLeft size={20} strokeWidth={2.4} />
          </button>
          <button
            type="button"
            className="circle-btn"
            disabled={offset >= 0}
            onClick={() => setOffset((o) => Math.min(0, o + 1))}
            aria-label="Mes siguiente"
          >
            <ChevronRight size={20} strokeWidth={2.4} />
          </button>
        </div>
      </div>
      <div className="cal-grid">
        {DOW.map((d) => (
          <span key={d} className="cal-dow" aria-hidden="true">
            {d}
          </span>
        ))}
        {cells.map((day, i) =>
          day === null ? (
            <span key={`x${i}`} />
          ) : (
            <button
              key={day}
              type="button"
              disabled={!byDay.has(day)}
              className={`cal-day ${byDay.has(day) ? 'is-trained' : ''} ${isToday(day) ? 'is-today' : ''}`}
              aria-label={`${day}${byDay.has(day) ? `, ${byDay.get(day)!.length} ${byDay.get(day)!.length === 1 ? 'entreno' : 'entrenos'}` : ''}${isToday(day) ? ', hoy' : ''}`}
              onClick={() => {
                const ids = byDay.get(day) ?? []
                if (ids.length === 0) return
                const i = turn.day === day ? (turn.i + 1) % ids.length : 0
                setTurn({ day, i })
                onPickDay(ids[i])
              }}
            >
              {day}
              {(byDay.get(day)?.length ?? 0) > 1 && <i className="cal-multi" aria-hidden="true" />}
            </button>
          )
        )}
      </div>
      <p className="cal-foot">
        {monthCount === 0
          ? 'Sin entrenos este mes'
          : `${monthCount} ${monthCount === 1 ? 'entreno' : 'entrenos'} este mes`}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Historial por meses
// ---------------------------------------------------------------------------

/** Entrenos que se pintan de golpe; el resto, al pedirlos. */
const PAGE = 40

export function HistoryView(props: { data: AppData; update: Update; onStarted: () => void }) {
  const { data, update, onStarted } = props
  const [openId, setOpenId] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)

  // abre un entreno Y se desplaza hasta él (desde el calendario)
  const openAndScroll = (id: string) => {
    const i = sessions.findIndex((s) => s.id === id)
    if (i >= shown) setShown(i + PAGE)
    setOpenId(id)
    setTimeout(() => {
      document.getElementById(`hsession-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  const sessions = data.sessions.filter((s) => s.finished).sort((a, b) => b.date.localeCompare(a.date))

  const prCount = useMemo(() => {
    const out = new Map<string, number>()
    for (const e of prEvents(data)) out.set(e.sessionId, (out.get(e.sessionId) ?? 0) + 1)
    return out
  }, [data])

  const groups: [string, Session[]][] = []
  for (const s of sessions.slice(0, shown)) {
    const key = capitalize(new Date(s.date).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))
    const last = groups[groups.length - 1]
    if (last && last[0] === key) last[1].push(s)
    else groups.push([key, [s]])
  }

  const remove = async (session: Session) => {
    const ok = await confirmDialog({
      title: '¿Borrar este entreno?',
      message: 'Desaparece del historial y de tus gráficas.',
      confirm: 'Borrar',
      destructive: true
    })
    if (!ok) return
    update((d) => ({ ...d, sessions: d.sessions.filter((s) => s.id !== session.id) }))
    toast('Entreno borrado', {
      action: {
        label: 'Deshacer',
        run: () => update((d) => ({ ...d, sessions: [...d.sessions, session] }))
      }
    })
  }

  /** Solo puede haber un entreno abierto. */
  const blocked = () => {
    if (!data.sessions.some((s) => !s.finished)) return false
    toast('Termina antes el entreno que tienes en curso', { tone: 'warn' })
    return true
  }

  const reopen = (session: Session) => {
    if (blocked()) return
    update((d) => ({
      ...d,
      sessions: d.sessions.map((s) =>
        s.id === session.id
          ? // reabierto: su duración es la que fue, no hasta hoy
            { ...s, finished: false, exercises: s.exercises.map((l) => ({ ...l, sets: l.sets.map((x) => ({ ...x, done: true })) })) }
          : s
      )
    }))
    onStarted()
  }

  const repeat = async (session: Session) => {
    if (blocked()) return
    const ok = await confirmDialog({
      title: `¿Repetir ${session.routineName}?`,
      message: 'Empieza un entreno nuevo con los ejercicios y las marcas de ese día.',
      confirm: 'Empezar'
    })
    if (!ok) return
    repeatSession(update, session)
    onStarted()
  }

  return (
    <div className="view">
      <PageHeader
        title="Historial"
        subtitle={`${sessions.length} ${sessions.length === 1 ? 'entreno registrado' : 'entrenos registrados'}`}
        trailing={<AvatarButton />}
      />

      <MonthCalendar data={data} onPickDay={openAndScroll} />

      {groups.map(([month, list]) => (
        <Section key={month} title={month}>
          {list.map((session) => {
            const open = openId === session.id
            const sets = sessionSetCount(session)
            const count = `${sets} ${sets === 1 ? 'serie' : 'series'}`
            const prs = prCount.get(session.id) ?? 0
            return (
              <div key={session.id} id={`hsession-${session.id}`} className="history-item">
                <Row
                  thumb={
                    <DayThumb
                      heat={heatOf(
                        session.exercises.map((l) => ({
                          def: getExercise(data, l.exerciseId),
                          variant: l.variant,
                          sets: workingSets(l.sets).length
                        }))
                      )}
                    />
                  }
                  title={session.routineName}
                  subtitle={[
                    capitalize(
                      new Date(session.date).toLocaleDateString('es-ES', {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short'
                      })
                    ),
                    count
                  ].join(' · ')}
                  detail={
                    prs > 0 ? (
                      <span className="pr-badge">
                        <Trophy size={14} strokeWidth={2.4} aria-hidden="true" />
                        {prs}
                      </span>
                    ) : undefined
                  }
                  accessory={
                    <ChevronDown
                      className={`disclosure ${open ? 'is-open' : ''}`}
                      size={18}
                      strokeWidth={2.4}
                      aria-hidden="true"
                    />
                  }
                  onClick={() => setOpenId(open ? null : session.id)}
                  ariaLabel={`${session.routineName}, ${count}${prs > 0 ? `, ${prs} récords` : ''}. ${open ? 'Ocultar' : 'Ver'} detalle`}
                />
                {open && (
                  <div className="history-detail">
                    {session.note && <p className="history-note">{session.note}</p>}
                    {session.exercises.map((log, i) => {
                      const def = getExercise(data, log.exerciseId)
                      if (!def) return null
                      const label = logLabel(log.variant, log.brand)
                      return (
                        <div key={i} className="history-ex">
                          <span className="history-ex-name">
                            {def.name}
                            {label && <span className="muted"> · {label}</span>}
                          </span>
                          <span className="history-ex-sets">
                            {log.sets.map((s) => fmtSet(s, def.bodyweight)).join('  ·  ')}
                          </span>
                        </div>
                      )
                    })}
                    <div className="history-actions">
                      <button type="button" className="btn btn-gray btn-sm" onClick={() => repeat(session)}>
                        <RotateCcw size={15} strokeWidth={2.4} />
                        Repetir
                      </button>
                      <button type="button" className="btn btn-gray btn-sm" onClick={() => reopen(session)}>
                        <Pencil size={15} strokeWidth={2.4} />
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-gray btn-sm is-destructive"
                        onClick={() => void remove(session)}
                      >
                        <Trash2 size={15} strokeWidth={2.4} />
                        Borrar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </Section>
      ))}

      {sessions.length > shown && (
        <button type="button" className="btn btn-gray btn-block" onClick={() => setShown((n) => n + PAGE)}>
          Ver más ({sessions.length - shown})
        </button>
      )}

      {sessions.length === 0 && (
        <div className="group">
          <EmptyState icon={<CalendarDays size={28} />} title="Sin entrenos todavía">
            Cuando termines tu primer entreno aparecerá aquí, con cada serie apuntada.
          </EmptyState>
        </div>
      )}
    </div>
  )
}

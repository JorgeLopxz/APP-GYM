import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent as RTouchEvent
} from 'react'
import {
  BicepsFlexed,
  CalendarDays,
  Dumbbell,
  Timer,
  TrendingUp,
  type LucideIcon
} from 'lucide-react'
import type { AppData, Update } from './types'
import {
  loadData,
  loadTimer,
  rescuedRaw,
  requestPersistence,
  saveData,
  saveTimer,
  type TimerState
} from './lib/storage'
import { backupNow } from './lib/backup'
import { finishedSessions, todayKey } from './lib/stats'
import { notifyTimerDone, timerBeep, unlockAudio, updateCreatineBadge } from './lib/notify'
import { cancelPushTimer, markCreatineTakenOnServer, schedulePushTimer, syncPushSettings } from './lib/push'
import { scroller, scrollPos, scrollToTop } from './lib/scroll'
import { ChromeContext, type CoachOpen } from './components/chrome'
import { DialogHost, toast } from './components/dialogs'
import { WorkoutView } from './views/WorkoutView'
import { ProgressView } from './views/ProgressView'
import { MusclesView } from './views/MusclesView'
import { HistoryView } from './views/HistoryView'
import { TimerAccessory, TimerView } from './views/TimerView'
import { ProfileSheet, SettingsSheet } from './views/SettingsView'
import { CoachSheet } from './views/coach/CoachSheet'

type Tab = 'entreno' | 'timer' | 'progreso' | 'musculos' | 'historial'

const TABS: { id: Tab; label: string; Icon: LucideIcon }[] = [
  { id: 'entreno', label: 'Entreno', Icon: Dumbbell },
  { id: 'timer', label: 'Descanso', Icon: Timer },
  { id: 'progreso', label: 'Progreso', Icon: TrendingUp },
  { id: 'musculos', label: 'Músculos', Icon: BicepsFlexed },
  { id: 'historial', label: 'Historial', Icon: CalendarDays }
]

/** Gestos que no deben cambiar de pestaña: controles que ya usan el dedo. */
const NO_SWIPE =
  'input, textarea, select, iframe, .sheet-root, .menu-layer, .chart-svg, .chip-scroll, .edit-grip, .timer-dial, [data-no-drag]'

const SAVE_DELAY = 150

/**
 * Guarda los cambios con un pequeño retardo (escribir en un campo no debe
 * serializarlo todo en cada tecla) y siempre al salir de la app.
 */
function useAutosave(data: AppData) {
  const latest = useRef(data)
  latest.current = data
  const saved = useRef<AppData | null>(null)
  const warned = useRef(false)

  const flush = useCallback(() => {
    if (saved.current === latest.current) return
    if (saveData(latest.current)) {
      saved.current = latest.current
      warned.current = false
    } else if (!warned.current) {
      warned.current = true
      toast('No se ha podido guardar: exporta una copia en Ajustes', { tone: 'warn', ms: 8000 })
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(flush, SAVE_DELAY)
    return () => clearTimeout(id)
  }, [data, flush])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [flush])
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadData())
  const [tab, setTab] = useState<Tab>('entreno')
  const [dir, setDir] = useState<0 | 1 | -1>(0)
  const [rootKey, setRootKey] = useState(0)
  const [timer, setTimer] = useState<TimerState>(() => loadTimer(data.settings.restSeconds))
  // primera vez: la app te pide tus métricas (edad, sexo, altura, peso)
  const [askProfile, setAskProfile] = useState(() => !data.profile.prompted)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [coach, setCoach] = useState<CoachOpen | null>(null)
  // rutina abierta: vive aquí para no perderse al cambiar de pestaña
  const [programId, setProgramId] = useState<string | null>(null)
  const backRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    requestPersistence()
    if (rescuedRaw()) {
      toast('No se pudieron leer tus datos: hay una copia en Ajustes', { tone: 'warn', ms: 9000 })
    }
  }, [])

  useAutosave(data)

  // copia automática: una al abrir y otra al terminar cada entreno
  const finishedCount = finishedSessions(data).length
  useEffect(() => {
    if (finishedCount > 0) void backupNow(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishedCount])

  useEffect(() => {
    saveTimer(timer)
  }, [timer])

  // pitido + notificación al llegar a cero, estés en la pestaña que estés
  const beepedAt = useRef<number | null>(null)
  useEffect(() => {
    if (timer.endsAt === null || timer.pausedRemaining !== null) return
    if (Date.now() >= timer.endsAt) return // ya estaba terminado al montar
    const endsAt = timer.endsAt
    const id = setInterval(() => {
      if (Date.now() >= endsAt && beepedAt.current !== endsAt) {
        beepedAt.current = endsAt
        timerBeep()
        // si hay push activo, el aviso llega del servidor: no dupliques
        if (!data.settings.pushEnabled) void notifyTimerDone()
        clearInterval(id)
      }
    }, 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer.endsAt, timer.pausedRemaining])

  // puntito en el icono mientras la creatina del día esté pendiente
  useEffect(() => {
    const refresh = () =>
      updateCreatineBadge(
        data.settings.creatineEnabled &&
          !data.settings.creatineTaken.includes(todayKey())
      )
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [data.settings.creatineEnabled, data.settings.creatineTaken])

  // al marcar la creatina de hoy, dile al servidor que pare de insistir (y si la
  // desmarcas, que vuelva a avisar)
  const lastTakenSync = useRef<string>('')
  useEffect(() => {
    if (!data.settings.pushEnabled) return
    const today = todayKey()
    const day = data.settings.creatineTaken.includes(today) ? today : ''
    if (lastTakenSync.current === day) return
    lastTakenSync.current = day
    void markCreatineTakenOnServer(day)
  }, [data.settings.pushEnabled, data.settings.creatineTaken])

  // hora de la creatina y si quieres el aviso: el servidor debe saberlo
  const pushPrefs = `${data.settings.creatineHour}|${data.settings.creatineEnabled}`
  const lastPrefs = useRef(pushPrefs)
  useEffect(() => {
    if (!data.settings.pushEnabled || lastPrefs.current === pushPrefs) return
    const id = window.setTimeout(() => {
      lastPrefs.current = pushPrefs
      void syncPushSettings(data.settings.creatineHour, data.settings.creatineEnabled)
    }, 800)
    return () => clearTimeout(id)
  }, [pushPrefs, data.settings.pushEnabled, data.settings.creatineHour, data.settings.creatineEnabled])

  const update: Update = useCallback((fn) => setData(fn), [])

  // descanso al marcar una serie (o desde cualquier pantalla)
  const duration = useRef(timer.duration)
  duration.current = timer.duration
  const startRest = useCallback((seconds?: number) => {
    unlockAudio() // iOS solo deja sonar audio desbloqueado en un gesto
    const total = seconds ?? duration.current
    const endsAt = Date.now() + total * 1000
    setTimer((t) => ({ ...t, endsAt, pausedRemaining: null, total }))
    void schedulePushTimer(endsAt)
  }, [])

  // al terminar o descartar el entreno ya no hay nada que descansar
  const training = data.sessions.some((s) => !s.finished)
  const wasTraining = useRef(training)
  useEffect(() => {
    if (wasTraining.current && !training) {
      setTimer((t) => ({ duration: t.duration, endsAt: null, pausedRemaining: null }))
      void cancelPushTimer()
    }
    wasTraining.current = training
  }, [training])

  // posición de cada pestaña: al volver sigues donde estabas
  const positions = useRef<Partial<Record<Tab, number>>>({})

  const goTab = (next: Tab) => {
    if (next === tab) {
      // como en iOS: tocar la pestaña activa sube arriba y, si ya lo estás,
      // vuelve a la pantalla raíz de la sección
      if (scrollPos() > 4) scrollToTop(true)
      else {
        if (tab === 'entreno') setProgramId(null)
        setRootKey((k) => k + 1)
      }
      return
    }
    positions.current[tab] = scrollPos()
    const i = TABS.findIndex((t) => t.id === tab)
    const j = TABS.findIndex((t) => t.id === next)
    setDir(j > i ? 1 : -1)
    setTab(next)
  }

  useLayoutEffect(() => {
    scroller()?.scrollTo(0, positions.current[tab] ?? 0)
  }, [tab])

  useLayoutEffect(() => {
    positions.current = {}
  }, [rootKey])

  // ---- deslizar horizontal para cambiar de pestaña; desde el borde, volver ----
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null)
  const onTouchStart = (e: RTouchEvent) => {
    const target = e.target as HTMLElement
    if (target.closest(NO_SWIPE)) {
      swipe.current = null
      return
    }
    const touch = e.touches[0]
    swipe.current = { x: touch.clientX, y: touch.clientY, t: Date.now() }
  }
  const onTouchEnd = (e: RTouchEvent) => {
    const s = swipe.current
    swipe.current = null
    if (!s) return
    const touch = e.changedTouches[0]
    const dx = touch.clientX - s.x
    const dy = touch.clientY - s.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - s.t > 700) return
    if (s.x < 32 && dx > 0 && backRef.current) {
      backRef.current()
      return
    }
    const i = TABS.findIndex((t) => t.id === tab)
    const j = i + (dx < 0 ? 1 : -1)
    if (j >= 0 && j < TABS.length) goTab(TABS[j].id)
  }

  const chrome = useMemo(
    () => ({
      openSettings: () => setSettingsOpen(true),
      name: data.profile.nombre,
      photo: data.profile.foto,
      sexo: data.profile.sexo,
      setBack: (fn: (() => void) | null) => {
        backRef.current = fn
      },
      openCoach: (open?: CoachOpen) => setCoach(open ?? {}),
      startRest
    }),
    [data.profile.nombre, data.profile.foto, data.profile.sexo, startRest]
  )

  const timerActive = timer.endsAt !== null || timer.pausedRemaining !== null
  const showAccessory = timerActive && tab !== 'timer'
  const tabIndex = TABS.findIndex((t) => t.id === tab)

  return (
    <ChromeContext.Provider value={chrome}>
      <div className={`app ${showAccessory ? 'has-accessory' : ''}`}>
        <div id="scroller" className="scroller">
          <main
            className={`content ${dir === 1 ? 'slide-next' : dir === -1 ? 'slide-prev' : ''}`}
            key={`${tab}-${rootKey}`}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {tab === 'entreno' && (
              <WorkoutView
                data={data}
                update={update}
                programId={programId}
                setProgramId={setProgramId}
              />
            )}
            {tab === 'timer' && (
              <TimerView data={data} update={update} timer={timer} setTimer={setTimer} />
            )}
            {tab === 'progreso' && <ProgressView data={data} update={update} />}
            {tab === 'musculos' && <MusclesView data={data} />}
            {tab === 'historial' && (
              <HistoryView data={data} update={update} onStarted={() => {
                  positions.current.entreno = 0
                  goTab('entreno')
                }} />
            )}
          </main>
        </div>

        {showAccessory && (
          <TimerAccessory
            timer={timer}
            setTimer={setTimer}
            update={update}
            onOpen={() => goTab('timer')}
          />
        )}

        <nav className="tabbar" aria-label="Secciones">
          <div className="tabbar-inner" style={{ '--i': tabIndex } as CSSProperties}>
            <span className="tab-indicator" aria-hidden="true" />
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`tab ${tab === id ? 'is-active' : ''}`}
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => goTab(id)}
              >
                <Icon strokeWidth={tab === id ? 2.3 : 1.9} aria-hidden="true" />
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>

        {settingsOpen && (
          <SettingsSheet
            data={data}
            update={update}
            replace={setData}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {askProfile && (
          <ProfileSheet data={data} update={update} onClose={() => setAskProfile(false)} />
        )}
        {coach && (
          <CoachSheet
            data={data}
            update={update}
            open={coach}
            onClose={() => setCoach(null)}
            onOpenProgram={(id) => {
              setCoach(null)
              setProgramId(id)
              positions.current.entreno = 0
              setTab('entreno')
              scrollToTop()
            }}
            onStarted={() => {
              setCoach(null)
              positions.current.entreno = 0
              setTab('entreno')
              scrollToTop()
            }}
          />
        )}
      </div>
      <DialogHost />
    </ChromeContext.Provider>
  )
}

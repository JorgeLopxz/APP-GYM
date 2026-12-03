import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  BellOff,
  Camera,
  CalendarPlus,
  Check,
  Download,
  History,
  LifeBuoy,
  LoaderCircle,
  MessageCircle,
  Pill,
  Target,
  Timer,
  Trash2,
  Upload
} from 'lucide-react'
import type { AppData, Update } from '../types'
import { currentBodyweight } from '../types'
import { backupNow, listBackups, readBackup, type BackupInfo } from '../lib/backup'
import { clearChat } from '../lib/coachChat'
import { creatineStreak, fmtRelative, fmtWeight, todayKey, weeklyGoal } from '../lib/stats'
import { clearRescued, exportJSON, importJSON, parseBackup, rescuedRaw, resetData } from '../lib/storage'
import { downloadCreatineICS } from '../lib/ics'
import { disablePush, enablePush, pushDiagnostics, testServerPush } from '../lib/push'
import {
  EmptyState,
  NumberField,
  PopupSelect,
  Row,
  Section,
  Segmented,
  Sheet,
  Switch
} from '../components/ui'
import { Avatar } from '../components/chrome'
import { alertDialog, confirmDialog, toast } from '../components/dialogs'
import { PhotoCropSheet } from '../components/PhotoCropSheet'

/** Versión visible de la app. Súbela en cada release. */
export const APP_VERSION = 'v0.28.1'

// ---------------------------------------------------------------------------
// Perfil corporal: la app pide tus métricas para afinar los cálculos
// ---------------------------------------------------------------------------

export function ProfileSheet(props: { data: AppData; update: Update; onClose: () => void }) {
  const { data, update, onClose } = props
  const p = data.profile
  const [nombre, setNombre] = useState(p.nombre ?? '')
  const [edad, setEdad] = useState(p.edad ?? 20)
  const [sexo, setSexo] = useState<'M' | 'F'>(p.sexo ?? 'M')
  const [altura, setAltura] = useState(p.alturaCm ?? 175)
  const [peso, setPeso] = useState(currentBodyweight(p) ?? 70)
  const [foto, setFoto] = useState(p.foto)
  const photoRef = useRef<HTMLInputElement>(null)

  // la foto elegida pasa primero por la hoja de ajuste (encuadre y zoom)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const pickPhoto = (file: File | undefined) => {
    if (file) setCropFile(file)
  }

  const save = () => {
    update((d) => {
      const today = todayKey()
      // cambiar la foto o el nombre no es pesarse: solo se apunta si lo tocas
      const weighed = currentBodyweight(d.profile) !== peso
      const log = d.profile.pesoLog.filter((e) => e.date !== today)
      return {
        ...d,
        profile: {
          ...d.profile,
          nombre: nombre.trim() || undefined,
          foto,
          edad,
          sexo,
          alturaCm: altura,
          pesoLog: weighed
            ? [...log, { date: today, kg: peso }].sort((a, b) => a.date.localeCompare(b.date))
            : d.profile.pesoLog,
          prompted: true
        }
      }
    })
    onClose()
  }

  const skip = () => {
    update((d) => ({ ...d, profile: { ...d.profile, prompted: true } }))
    onClose()
  }

  return (
    <Sheet
      onClose={skip}
      title="Tu perfil"
      size="large"
      leading={
        <button type="button" className="btn btn-plain" onClick={skip}>
          Ahora no
        </button>
      }
      trailing={
        <button type="button" className="glass-btn is-text is-tint" onClick={save}>
          Guardar
        </button>
      }
    >
      <div className="profile-card">
        <Avatar name={nombre} photo={foto} />
        <div className="photo-actions">
          <button
            type="button"
            className="btn btn-tinted btn-sm"
            onClick={() => photoRef.current?.click()}
          >
            <Camera size={16} strokeWidth={2.4} />
            {foto ? 'Cambiar foto' : 'Añadir foto'}
          </button>
          {foto && (
            <button type="button" className="btn btn-plain btn-sm is-destructive" onClick={() => setFoto(undefined)}>
              Quitar
            </button>
          )}
        </div>
        <input
          ref={photoRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            pickPhoto(file)
          }}
        />
      </div>
      <p className="sheet-lead">
        Cada móvil guarda sus propios datos. Con tu peso, las dominadas cuentan los kilos reales y se
        estiman tus calorías; si eres mujer, el mapa muscular muestra un cuerpo femenino.
      </p>
      <Section>
        <div className="field-row">
          <input
            placeholder="¿Cómo te llamas?"
            value={nombre}
            autoComplete="given-name"
            onChange={(e) => setNombre(e.target.value)}
            aria-label="Nombre"
          />
        </div>
      </Section>
      <Section title="Datos corporales">
        <Row title="Edad" accessory={<NumberField value={edad} step={1} min={10} onChange={setEdad} ariaLabel="Edad en años" />} />
        <Row
          title="Sexo"
          accessory={
            <div className="row-segmented">
              <Segmented
                ariaLabel="Sexo"
                value={sexo}
                onChange={setSexo}
                options={[
                  { value: 'M', label: 'Hombre' },
                  { value: 'F', label: 'Mujer' }
                ]}
              />
            </div>
          }
        />
        <Row
          title="Altura"
          subtitle="cm"
          accessory={<NumberField value={altura} step={1} min={100} onChange={setAltura} ariaLabel="Altura en centímetros" />}
        />
        <Row
          title="Peso"
          subtitle="kg"
          accessory={<NumberField value={peso} step={0.5} min={30} onChange={setPeso} ariaLabel="Peso en kilos" />}
        />
      </Section>
      {cropFile && (
        <PhotoCropSheet
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onDone={(url) => {
            setFoto(url)
            setCropFile(null)
          }}
        />
      )}
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Ajustes (desde el avatar)
// ---------------------------------------------------------------------------

export function SettingsSheet(props: {
  data: AppData
  update: Update
  replace: (d: AppData) => void
  onClose: () => void
}) {
  const { data, update, replace, onClose } = props
  const { settings, profile } = data
  const fileRef = useRef<HTMLInputElement>(null)
  const [notifMsg, setNotifMsg] = useState<string | null>(null)
  const [editingProfile, setEditingProfile] = useState(false)
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [rescued, setRescued] = useState(() => rescuedRaw())

  /** Sustituye todos los datos, guardando antes una copia de lo que había. */
  const swapData = async (next: AppData, message: string) => {
    const previous = data
    await backupNow(data, '-antes')
    replace(next)
    toast(message, { action: { label: 'Deshacer', run: () => replace(previous) }, ms: 8000 })
  }

  const importFile = async (file: File) => {
    let imported: AppData
    try {
      imported = await importJSON(file)
    } catch {
      void alertDialog('No se puede importar', 'Ese archivo no parece una copia de HIERRO.')
      return
    }
    const n = imported.sessions.filter((s) => s.finished).length
    const ok = await confirmDialog({
      title: '¿Sustituir tus datos?',
      message: `La copia tiene ${n} entrenos y ${imported.routines.length} días de rutina. Lo que hay ahora se reemplaza.`,
      confirm: 'Sustituir',
      destructive: true
    })
    if (ok) await swapData(imported, 'Copia restaurada')
  }

  const wipe = async () => {
    const ok = await confirmDialog({
      title: '¿Borrar todo?',
      message: 'Se vacían tu historial, rutinas y perfil en este móvil. Queda una copia automática por si te arrepientes.',
      confirm: 'Borrar todo',
      destructive: true
    })
    if (!ok) return
    await disablePush().catch(() => {})
    await backupNow(data, '-antes')
    clearChat()
    const previous = data
    replace(resetData())
    toast('Datos borrados', { action: { label: 'Deshacer', run: () => replace(previous) }, ms: 8000 })
  }

  const exportNow = () => {
    exportJSON(data)
    setSettings({ lastExport: new Date().toISOString() })
  }

  const takenToday = settings.creatineTaken.includes(todayKey())
  const streak = creatineStreak(settings.creatineTaken)
  const bw = currentBodyweight(profile)

  const meta = [
    profile.edad ? `${profile.edad} años` : '',
    profile.alturaCm ? `${profile.alturaCm} cm` : '',
    bw ? `${fmtWeight(bw)} kg` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  const setSettings = (patch: Partial<AppData['settings']>) =>
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))

  const toggleTaken = () =>
    update((d) => {
      const t = todayKey() // fresco: a prueba de medianoche
      const has = d.settings.creatineTaken.includes(t)
      return {
        ...d,
        settings: {
          ...d.settings,
          creatineTaken: has ? d.settings.creatineTaken.filter((x) => x !== t) : [...d.settings.creatineTaken, t]
        }
      }
    })

  const togglePush = () => {
    setBusy(true)
    if (settings.pushEnabled) {
      void disablePush().then(() => {
        setSettings({ pushEnabled: false })
        setNotifMsg('Avisos desactivados en este móvil.')
        setBusy(false)
      })
      return
    }
    setNotifMsg('Activando…')
    void enablePush(settings.creatineHour, settings.creatineEnabled).then((result) => {
      if (result === 'ok') {
        setSettings({ pushEnabled: true })
        // confirmación automática: te llega un push ahora mismo
        void testServerPush().then((r) =>
          setNotifMsg(
            r.includes('201') || r.includes('AHORA')
              ? '¡Activados! Te acabamos de enviar un aviso de prueba.'
              : 'Activados, pero el aviso de prueba no salió: ' + r
          )
        )
      } else {
        setNotifMsg(result)
      }
      setBusy(false)
    })
  }

  const diag = pushDiagnostics()

  return (
    <Sheet
      onClose={onClose}
      title="Ajustes"
      size="large"
      trailing={
        <button type="button" className="glass-btn is-text is-tint" onClick={onClose}>
          OK
        </button>
      }
    >
      <div className="profile-card">
        <button
          type="button"
          className="avatar-lg-btn"
          onClick={() => setEditingProfile(true)}
          aria-label="Editar perfil y foto"
        >
          <Avatar name={profile.nombre} photo={profile.foto} />
        </button>
        <span className="profile-name">{profile.nombre ?? 'Tu perfil'}</span>
        <span className="profile-meta">{meta || 'Añade tus datos para afinar calorías y dominadas'}</span>
        <button type="button" className="btn btn-tinted btn-sm" onClick={() => setEditingProfile(true)}>
          {profile.edad ? 'Editar perfil' : 'Completar perfil'}
        </button>
      </div>

      <Section
        title="Creatina"
        footer={
          settings.creatineEnabled
            ? 'Aparece en Entreno cada día hasta que la marques.'
            : 'Actívalo para llevar la cuenta de tus días seguidos.'
        }
      >
        <Row
          icon={<Pill />}
          title="Recordatorio diario"
          accessory={
            <Switch
              checked={settings.creatineEnabled}
              onChange={(v) => setSettings({ creatineEnabled: v })}
              label="Recordatorio diario de creatina"
            />
          }
        />
        {settings.creatineEnabled && (
          <>
            <Row
              title="Hora del aviso"
              accessory={
                <input
                  type="time"
                  className="time-input"
                  value={settings.creatineHour}
                  aria-label="Hora del recordatorio"
                  onChange={(e) => {
                    // vacío mientras se edita: el servidor exige HH:MM
                    if (e.target.value) setSettings({ creatineHour: e.target.value })
                  }}
                />
              }
            />
            <Row
              title="Tomada hoy"
              subtitle={streak > 0 ? `${streak} ${streak === 1 ? 'día seguido' : 'días seguidos'}` : undefined}
              accessory={
                <button
                  type="button"
                  className={`check-circle ${takenToday ? 'is-on' : ''}`}
                  onClick={toggleTaken}
                  aria-pressed={takenToday}
                  aria-label={takenToday ? 'Desmarcar la creatina de hoy' : 'Marcar la creatina como tomada'}
                >
                  <Check size={18} strokeWidth={3} />
                </button>
              }
            />
          </>
        )}
      </Section>

      <Section
        title="Avisos en el móvil"
        footer={`Llegan aunque tengas la app cerrada: el fin de cada descanso${
          settings.creatineEnabled
            ? ` y la creatina, a las ${settings.creatineHour} y cada hora hasta que la marques`
            : ''
        }. Necesita HIERRO instalada en la pantalla de inicio (iOS 16.4+).`}
      >
        <Row
          icon={settings.pushEnabled ? <BellOff /> : <Bell />}
          tone="red"
          title={settings.pushEnabled ? 'Desactivar avisos' : 'Activar avisos'}
          tint={!settings.pushEnabled}
          onClick={togglePush}
          disabled={busy}
          accessory={busy ? <LoaderCircle className="spin muted" size={20} aria-label="Cargando" /> : undefined}
        />
        {notifMsg && (
          <div className="row">
            <span className="row-sub" role="status">
              {notifMsg}
            </span>
          </div>
        )}
        {!settings.pushEnabled && (
          <div className="row">
            <span className="row-sub">
              {diag.standalone ? 'App instalada' : 'Ábrela desde su icono, no desde Safari'} ·{' '}
              {diag.permission === 'denied'
                ? 'permiso bloqueado (Ajustes de iOS → Notificaciones → HIERRO)'
                : diag.permission === 'granted'
                  ? 'permiso concedido'
                  : 'permiso sin pedir'}
            </span>
          </div>
        )}
        {settings.creatineEnabled && (
          <Row
            icon={<CalendarPlus />}
            tone="gray"
            title="Creatina en el calendario"
            subtitle="Alternativa sin avisos del servidor"
            onClick={() => downloadCreatineICS(settings.creatineHour)}
          />
        )}
      </Section>

      <Section title="Entreno">
        <Row
          icon={<Target />}
          title="Objetivo semanal"
          accessory={
            <PopupSelect
              ariaLabel="Entrenos por semana"
              value={String(weeklyGoal(data))}
              options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({
                value: String(n),
                label: `${n} ${n === 1 ? 'día' : 'días'}`
              }))}
              onChange={(v) => setSettings({ weeklyGoal: Number(v) })}
            />
          }
        />
        <Row
          icon={<Timer />}
          title="Descanso automático"
          subtitle="Empieza al marcar una serie"
          accessory={
            <Switch
              checked={settings.autoRest === true}
              onChange={(autoRest) => setSettings({ autoRest })}
              label="Empezar el descanso al marcar una serie"
            />
          }
        />
      </Section>

      <Section
        title="Entrenador"
        footer="El chat lo contesta Google Gemini a través de tu servidor. Con esto activado recibe, en cada mensaje, tu perfil (sin foto) y un resumen de tus rutinas y entrenos; nada queda guardado en el servidor. La conversación se guarda solo en este móvil."
      >
        <Row
          icon={<MessageCircle />}
          title="Contar con mis datos"
          accessory={
            <Switch
              checked={settings.coachShare !== false}
              onChange={(coachShare) => setSettings({ coachShare })}
              label="Compartir mis datos con el entrenador"
            />
          }
        />
      </Section>

      <Section
        title="Tus datos"
        footer={`Se guardan en este móvil, con una copia automática diaria. Esas copias se pierden si borras la app: exporta una de vez en cuando${
          settings.lastExport ? ` (la última, ${fmtRelative(settings.lastExport)})` : ''
        }.`}
      >
        {rescued && (
          <Row
            icon={<LifeBuoy />}
            tone="red"
            title="Datos que no se pudieron leer"
            subtitle="Guárdalos en un archivo"
            onClick={() => {
              downloadText(rescued, 'hierro-rescate.json')
              void confirmDialog({
                title: '¿Quitar este aviso?',
                message: 'Hazlo solo si ya has guardado el archivo.',
                confirm: 'Quitar'
              }).then((ok) => {
                if (!ok) return
                clearRescued()
                setRescued(null)
              })
            }}
          />
        )}
        <Row icon={<Download />} tone="gray" title="Exportar copia" onClick={exportNow} />
        <Row icon={<Upload />} tone="gray" title="Importar copia" onClick={() => fileRef.current?.click()} />
        <Row icon={<History />} tone="gray" title="Copias automáticas" chevron onClick={() => setRestoring(true)} />
        <Row
          icon={<Trash2 />}
          tone="red"
          title="Borrar todo y empezar de cero"
          destructive
          onClick={() => void wipe()}
        />
      </Section>
      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void importFile(file)
        }}
      />

      <Section title="Instalar en el iPhone">
        {[
          'Abre esta web en Safari.',
          'Toca Compartir: el cuadrado con la flecha.',
          'Elige «Añadir a pantalla de inicio».',
          'Abre HIERRO desde su icono: pantalla completa y sin conexión.'
        ].map((step, i) => (
          <div key={i} className="cue">
            <span className="cue-num">{i + 1}</span>
            <span>{step}</span>
          </div>
        ))}
      </Section>

      <p className="version-line">
        HIERRO {APP_VERSION} · {data.exercises.length} ejercicios en tu catálogo
        <br />
        Hecho a medida para Jorge
      </p>

      {editingProfile && (
        <ProfileSheet data={data} update={update} onClose={() => setEditingProfile(false)} />
      )}
      {restoring && (
        <BackupsSheet
          onClose={() => setRestoring(false)}
          onRestore={(next) => {
            setRestoring(false)
            void swapData(next, 'Copia restaurada')
          }}
        />
      )}
    </Sheet>
  )
}

function downloadText(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Copias que la app hace sola: una por día y antes de cada cambio delicado. */
function BackupsSheet(props: { onClose: () => void; onRestore: (d: AppData) => void }) {
  const { onClose, onRestore } = props
  const [list, setList] = useState<BackupInfo[] | null>(null)

  useEffect(() => {
    void listBackups().then(setList)
  }, [])

  const restore = async (b: BackupInfo) => {
    const ok = await confirmDialog({
      title: '¿Volver a esta copia?',
      message: `${b.sessions} entrenos. Lo que hay ahora se guarda también como copia.`,
      confirm: 'Restaurar'
    })
    if (!ok) return
    const json = await readBackup(b.id)
    try {
      if (!json) throw new Error()
      onRestore(parseBackup(json))
    } catch {
      void alertDialog('No se puede restaurar', 'Esta copia no se puede leer.')
    }
  }

  return (
    <Sheet onClose={onClose} title="Copias automáticas">
      <Section footer="Se guardan las diez últimas en este móvil.">
        {(list ?? []).map((b) => (
          <Row
            key={b.id}
            title={new Date(b.savedAt).toLocaleString('es-ES', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit'
            })}
            subtitle={`${b.sessions} entrenos · ${b.routines} días de rutina${
              b.id.endsWith('-antes') || b.id.endsWith('-previa') ? ' · antes de un cambio' : ''
            }`}
            chevron
            onClick={() => void restore(b)}
          />
        ))}
        {list?.length === 0 && (
          <EmptyState icon={<History size={26} />} title="Aún no hay copias">
            La primera se hace al terminar tu primer entreno.
          </EmptyState>
        )}
      </Section>
    </Sheet>
  )
}

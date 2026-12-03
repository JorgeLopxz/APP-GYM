import { createContext, useContext, useEffect } from 'react'
import { MessageCircle, User } from 'lucide-react'

/** Lo que cualquier pantalla necesita del armazón de la app. */
export const ChromeContext = createContext<{
  openSettings: () => void
  name?: string
  /** Foto de perfil (data URL) */
  photo?: string
  sexo?: 'M' | 'F'
  /** Registra la acción de «volver» para el gesto desde el borde izquierdo */
  setBack: (fn: (() => void) | null) => void
  /** Abre el chat del entrenador, con un primer mensaje opcional ya escrito */
  openCoach: (open?: CoachOpen) => void
  /** Arranca el descanso (segundos; si faltan, los que tengas puestos) */
  startRest: (seconds?: number) => void
}>({
  openSettings: () => {},
  setBack: () => {},
  openCoach: () => {},
  startRest: () => {}
})

export interface CoachOpen {
  /** Rutina de la que se quiere hablar */
  programId?: string
  /** Texto que se envía nada más abrir */
  send?: string
}

/** Avatar grande: foto, inicial o silueta. */
export function Avatar(props: { name?: string; photo?: string }) {
  const initial = props.name?.trim().charAt(0).toUpperCase()
  return (
    <span className="avatar-lg" aria-hidden="true">
      {props.photo ? (
        <img src={props.photo} alt="" />
      ) : (
        initial ?? <User size={40} strokeWidth={2} />
      )}
    </span>
  )
}

/** Avatar con tu foto o inicial: abre Perfil y ajustes (como en App Store). */
export function AvatarButton() {
  const { openSettings, name, photo } = useContext(ChromeContext)
  const initial = name?.trim().charAt(0).toUpperCase()
  return (
    <button
      type="button"
      className="avatar-btn"
      onClick={openSettings}
      aria-label="Perfil y ajustes"
    >
      {photo ? (
        <img src={photo} alt="" />
      ) : initial ? (
        <span>{initial}</span>
      ) : (
        <User size={19} strokeWidth={2.2} />
      )}
    </button>
  )
}

/** Botón del chat del entrenador en la cabecera. */
export function CoachButton(props: CoachOpen) {
  const { openCoach } = useContext(ChromeContext)
  return (
    <button
      type="button"
      className="glass-btn"
      onClick={() => openCoach(props)}
      aria-label="Hablar con el entrenador"
    >
      <MessageCircle size={20} strokeWidth={2.3} />
    </button>
  )
}

/** Mientras la pantalla esté montada, deslizar desde el borde izquierdo vuelve atrás. */
export function useBackGesture(onBack: () => void) {
  const { setBack } = useContext(ChromeContext)
  useEffect(() => {
    setBack(onBack)
    return () => setBack(null)
  }, [onBack, setBack])
}

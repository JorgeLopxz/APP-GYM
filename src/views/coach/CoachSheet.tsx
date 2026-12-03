import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Ellipsis,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  SquarePen
} from 'lucide-react'
import type { AppData, Update } from '../../types'
import { clearChat, sendToCoach, stopCoach, useChat, type ChatMessage } from '../../lib/coachChat'
import { starters } from '../../lib/coach'
import { Menu, Row, Section, Sheet, Switch, type MenuItem } from '../../components/ui'
import { confirmDialog } from '../../components/dialogs'
import type { CoachOpen } from '../../components/chrome'
import { RichText } from '../../components/RichText'
import { AssistantSheet } from '../workout/AssistantSheet'
import { ProposalCard } from './ProposalCard'

/** Chat con el entrenador: pregunta, ajusta y monta rutinas a medida. */
export function CoachSheet(props: {
  data: AppData
  update: Update
  open: CoachOpen
  onClose: () => void
  onOpenProgram: (programId: string) => void
  onStarted: () => void
}) {
  const { data, update, open, onClose, onOpenProgram, onStarted } = props
  const { messages, busy, streaming, building } = useChat()
  const [draft, setDraft] = useState('')
  const [guided, setGuided] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const sentOpen = useRef(false)

  const send = (text: string) => {
    if (!text.trim() || busy) return
    stick.current = true
    setDraft('')
    void sendToCoach(text, data, open.programId)
  }

  useEffect(() => {
    if (!open.send || sentOpen.current) return
    sentOpen.current = true
    void sendToCoach(open.send, data, open.programId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // sigue el final de la charla, salvo que hayas subido a releer
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const onScroll = () => {
      stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
    }
    box.addEventListener('scroll', onScroll, { passive: true })
    return () => box.removeEventListener('scroll', onScroll)
  }, [])

  useLayoutEffect(() => {
    const box = scrollRef.current
    if (box && stick.current) box.scrollTop = box.scrollHeight
  }, [messages.length, streaming, building, busy])

  // el campo crece con el texto hasta cinco líneas
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`
  }, [draft])

  const empty = messages.length === 0 && !busy
  const last = messages[messages.length - 1]
  const program = data.programs.find((p) => p.id === open.programId)
  const share = data.settings.coachShare !== false

  const setShare = (coachShare: boolean) =>
    update((d) => ({ ...d, settings: { ...d.settings, coachShare } }))

  const menu: MenuItem[] = [
    {
      label: 'Nueva conversación',
      icon: <SquarePen size={18} />,
      onSelect: () => {
        if (messages.length < 3) return clearChat()
        void confirmDialog({
          title: '¿Empezar de cero?',
          message: 'Se borra esta conversación. Las rutinas guardadas se quedan.',
          confirm: 'Empezar'
        }).then((ok) => ok && clearChat())
      }
    },
    {
      label: 'Asistente guiado',
      icon: <SlidersHorizontal size={18} />,
      onSelect: () => setGuided(true)
    },
    {
      label: share ? 'Dejar de compartir mis datos' : 'Compartir mis datos',
      icon: <ShieldCheck size={18} />,
      divider: true,
      onSelect: () => setShare(!share)
    }
  ]

  return (
    <Sheet
      onClose={onClose}
      title="Entrenador"
      size="large"
      className="coach"
      scrollRef={scrollRef}
      leading={
        <Menu items={menu} label="Opciones del chat" className="glass-btn">
          <Ellipsis size={20} strokeWidth={2.4} />
        </Menu>
      }
      footer={
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            send(draft)
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            placeholder={program ? `Pregunta sobre ${program.name}` : 'Escribe al entrenador'}
            aria-label="Mensaje para el entrenador"
            enterKeyHint="send"
            maxLength={2000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              send(draft)
            }}
          />
          {busy ? (
            <button type="button" className="composer-btn" onClick={stopCoach} aria-label="Parar la respuesta">
              <Square size={14} fill="currentColor" strokeWidth={0} />
            </button>
          ) : (
            <button type="submit" className="composer-btn" disabled={!draft.trim()} aria-label="Enviar">
              <ArrowUp size={20} strokeWidth={2.8} />
            </button>
          )}
        </form>
      }
    >
      {empty ? (
        <div className="coach-intro">
          <span className="coach-mark" aria-hidden="true">
            <MessageCircle size={30} strokeWidth={2.1} />
          </span>
          <p className="coach-hello">¿Qué quieres entrenar?</p>
          <p className="coach-lead">
            Cuéntame tu objetivo, los días que tienes, qué material hay en tu gimnasio o qué te
            molesta. Te monto la rutina y la vamos ajustando.
          </p>
          <div className="coach-starters">
            {starters(data, open.programId).map((s) => (
              <button key={s} type="button" className="coach-starter" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
          <Section footer="Lo que escribes lo contesta Google Gemini. Con esto activado recibe además tu perfil (sin foto) y un resumen de tus rutinas y últimos entrenos; nada se guarda en el servidor.">
            <Row
              title="Contar con mis datos"
              accessory={<Switch checked={share} onChange={setShare} label="Compartir mis datos con el entrenador" />}
            />
          </Section>
        </div>
      ) : (
        <div className="chat" role="log" aria-live="polite" aria-busy={busy}>
          {messages.map((m) => (
            <Message
              key={m.id}
              message={m}
              data={data}
              update={update}
              onRetry={m === last ? () => void sendToCoach('', data, open.programId) : undefined}
              onOpenProgram={onOpenProgram}
              onStarted={onStarted}
            />
          ))}
          {busy && (
            <div className="bubble is-coach">
              {streaming ? (
                <RichText text={streaming} />
              ) : (
                <span className="typing" aria-label="Escribiendo">
                  <i />
                  <i />
                  <i />
                </span>
              )}
              {building && (
                <span className="bubble-status">
                  <LoaderCircle className="spin" size={15} strokeWidth={2.6} aria-hidden="true" />
                  Montando la propuesta…
                </span>
              )}
            </div>
          )}
          {!busy && last?.role === 'coach' && (last.suggestions?.length ?? 0) > 0 && (
            <div className="chat-chips">
              {last.suggestions!.map((s) => (
                <button key={s} type="button" className="chip" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {guided && (
        <AssistantSheet
          data={data}
          update={update}
          onClose={() => setGuided(false)}
          onCreated={onOpenProgram}
        />
      )}
    </Sheet>
  )
}

function Message(props: {
  message: ChatMessage
  data: AppData
  update: Update
  onRetry?: () => void
  onOpenProgram: (programId: string) => void
  onStarted: () => void
}) {
  const { message: m, data, update, onRetry, onOpenProgram, onStarted } = props
  if (m.role === 'user') return <div className="bubble is-user">{m.text}</div>
  return (
    <>
      {m.text && (
        <div className={`bubble is-coach ${m.failed ? 'is-failed' : ''}`}>
          <RichText text={m.text} />
          {m.failed && onRetry && (
            <button type="button" className="inline-btn" onClick={onRetry}>
              <RotateCcw size={15} strokeWidth={2.6} />
              <span>Reintentar</span>
            </button>
          )}
        </div>
      )}
      {m.proposal && (
        <ProposalCard
          message={m}
          proposal={m.proposal}
          data={data}
          update={update}
          onOpenProgram={onOpenProgram}
          onStarted={onStarted}
        />
      )}
    </>
  )
}

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Check, TriangleAlert } from 'lucide-react'

/**
 * Alertas y avisos con el aspecto de la app. Sustituyen a confirm(), alert() y
 * prompt() del navegador, que en la PWA salen con otro estilo.
 *
 *   if (await confirmDialog({ title: '¿Borrar?', confirm: 'Borrar', destructive: true })) …
 *   toast('Serie eliminada', { action: { label: 'Deshacer', run } })
 */

interface DialogRequest {
  id: number
  title: string
  message?: string
  confirm: string
  cancel?: string
  destructive?: boolean
  input?: { value: string; placeholder?: string }
  resolve: (v: string | boolean | null) => void
}

interface ToastRequest {
  id: number
  text: string
  tone: 'ok' | 'warn'
  action?: { label: string; run: () => void }
  ms: number
}

interface HostState {
  dialogs: DialogRequest[]
  toast: ToastRequest | null
}

let seq = 0
let state: HostState = { dialogs: [], toast: null }
const listeners = new Set<() => void>()

function set(next: Partial<HostState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

function push(req: Omit<DialogRequest, 'id' | 'resolve'>): Promise<string | boolean | null> {
  return new Promise((resolve) => {
    set({ dialogs: [...state.dialogs, { ...req, id: ++seq, resolve }] })
  })
}

export function confirmDialog(o: {
  title: string
  message?: string
  confirm?: string
  cancel?: string
  destructive?: boolean
}): Promise<boolean> {
  return push({ confirm: 'Aceptar', cancel: 'Cancelar', ...o }).then((v) => v === true)
}

export function alertDialog(title: string, message?: string): Promise<void> {
  return push({ title, message, confirm: 'OK' }).then(() => undefined)
}

/** null = cancelado. */
export function promptDialog(o: {
  title: string
  message?: string
  value?: string
  placeholder?: string
  confirm?: string
}): Promise<string | null> {
  return push({
    title: o.title,
    message: o.message,
    confirm: o.confirm ?? 'Guardar',
    cancel: 'Cancelar',
    input: { value: o.value ?? '', placeholder: o.placeholder }
  }).then((v) => (typeof v === 'string' ? v : null))
}

export function toast(
  text: string,
  o: { tone?: 'ok' | 'warn'; action?: ToastRequest['action']; ms?: number } = {}
): void {
  set({
    toast: {
      id: ++seq,
      text,
      tone: o.tone ?? 'ok',
      action: o.action,
      ms: o.ms ?? (o.action ? 6000 : 2600)
    }
  })
}

export function dismissToast(): void {
  if (state.toast) set({ toast: null })
}

/** Se monta una sola vez, en la raíz. */
export function DialogHost() {
  const { dialogs, toast: t } = useSyncExternalStore(subscribe, () => state)
  const current = dialogs[0]

  useEffect(() => {
    if (!t) return
    const id = window.setTimeout(() => {
      if (state.toast?.id === t.id) set({ toast: null })
    }, t.ms)
    return () => clearTimeout(id)
  }, [t])

  return createPortal(
    <>
      {t && (
        <div key={t.id} className={`toast is-${t.tone}`} role="status">
          {t.tone === 'warn' ? (
            <TriangleAlert size={18} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Check size={18} strokeWidth={2.8} aria-hidden="true" />
          )}
          <span className="toast-text">{t.text}</span>
          {t.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                set({ toast: null })
                t.action!.run()
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
      {current && (
        <DialogBox
          key={current.id}
          req={current}
          onDone={(v) => {
            set({ dialogs: state.dialogs.filter((d) => d.id !== current.id) })
            current.resolve(v)
          }}
        />
      )}
    </>,
    document.body
  )
}

function DialogBox(props: { req: DialogRequest; onDone: (v: string | boolean | null) => void }) {
  const { req, onDone } = props
  const [text, setText] = useState(req.input?.value ?? '')
  const boxRef = useRef<HTMLDivElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<() => void>(() => {})

  const accept = () => onDone(req.input ? text : true)
  const cancel = () => onDone(null)
  cancelRef.current = cancel

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    if (req.input) boxRef.current?.querySelector('input')?.select()
    else okRef.current?.focus({ preventScroll: true })
    // en captura: Escape cierra el diálogo, no la hoja que tenga debajo
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      cancelRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [req.input])

  return (
    <div
      className="dialog-root"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && req.input && (e.target as HTMLElement).tagName === 'INPUT') accept()
        if (e.key === 'Tab') {
          // el foco no sale del diálogo
          const items = [...(boxRef.current?.querySelectorAll<HTMLElement>('input, button') ?? [])]
          const i = items.indexOf(document.activeElement as HTMLElement)
          e.preventDefault()
          items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus()
        }
      }}
    >
      <div className="dialog-scrim" onClick={req.cancel ? cancel : undefined} aria-hidden="true" />
      <div
        ref={boxRef}
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`dlg-${req.id}`}
        aria-describedby={req.message ? `dlg-m-${req.id}` : undefined}
      >
        <p id={`dlg-${req.id}`} className="dialog-title">
          {req.title}
        </p>
        {req.message && (
          <p id={`dlg-m-${req.id}`} className="dialog-message">
            {req.message}
          </p>
        )}
        {req.input && (
          <input
            className="field"
            value={text}
            placeholder={req.input.placeholder}
            onChange={(e) => setText(e.target.value)}
            enterKeyHint="done"
            aria-label={req.title}
            autoFocus
          />
        )}
        <div className="dialog-actions">
          {req.cancel && (
            <button type="button" className="btn btn-gray" onClick={cancel}>
              {req.cancel}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            className={`btn ${req.destructive ? 'btn-danger' : 'btn-filled'}`}
            onClick={accept}
          >
            {req.confirm}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Mantiene la interfaz anclada a lo que de verdad se ve en el móvil.
 *
 * En iOS el teclado no encoge el viewport de maquetación (ni `dvh`): solo el
 * `visualViewport`, y además el sistema desplaza la página para enseñar el
 * campo. Al cerrarse a veces deja ese desplazamiento a medias, y todo lo fijo
 * (la barra de pestañas) aparece a media pantalla. Aquí:
 *  - `--vvh` / `--vvt`: alto y desplazamiento del área visible (las hojas los usan);
 *  - `html.kb-open`: hay teclado, así que se esconde el cromo inferior;
 *  - al cerrarse el teclado, girar o volver a la app, la página vuelve a (0, 0).
 */

const KEYBOARD_MIN = 120

const EDITABLE =
  'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=button]), textarea, select, [contenteditable="true"]'

/** Métricas del área visible a partir de las medidas del navegador. */
export function viewportMetrics(m: {
  innerHeight: number
  vvHeight: number
  vvTop: number
  scale: number
  editing: boolean
}): { height: number; top: number; keyboard: boolean } | null {
  // con zoom de pellizco las medidas no hablan del teclado: no tocar nada
  if (m.scale > 1.01) return null
  const missing = m.innerHeight - m.vvHeight
  const keyboard = m.editing && missing > KEYBOARD_MIN
  return {
    height: Math.round(m.vvHeight),
    top: keyboard ? Math.max(0, Math.round(m.vvTop)) : 0,
    keyboard
  }
}

export function isEditing(): boolean {
  return document.activeElement?.matches?.(EDITABLE) ?? false
}

/** La página (no el contenedor interno) nunca debe quedarse desplazada. */
function resetPage() {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
  if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0
  if (document.body.scrollTop) document.body.scrollTop = 0
}

export function initViewport(): () => void {
  const root = document.documentElement
  const vv = window.visualViewport
  let raf = 0
  let wasOpen = false
  const timers: number[] = []

  const measure = () => {
    raf = 0
    const m = viewportMetrics({
      innerHeight: window.innerHeight,
      vvHeight: vv?.height ?? window.innerHeight,
      vvTop: vv?.offsetTop ?? 0,
      scale: vv?.scale ?? 1,
      editing: isEditing()
    })
    if (!m) return
    root.style.setProperty('--vvh', `${m.height}px`)
    root.style.setProperty('--vvt', `${m.top}px`)
    root.classList.toggle('kb-open', m.keyboard)
    if (wasOpen && !m.keyboard) resetPage()
    wasOpen = m.keyboard
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(measure)
  }
  // iOS termina su animación después del evento: se vuelve a medir al acabar
  const settle = () => {
    schedule()
    for (const ms of [120, 350, 700]) {
      timers.push(
        window.setTimeout(() => {
          measure()
          if (!isEditing()) resetPage()
        }, ms)
      )
    }
    if (timers.length > 24) timers.splice(0, timers.length - 24)
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') settle()
  }

  vv?.addEventListener('resize', schedule)
  vv?.addEventListener('scroll', schedule)
  window.addEventListener('resize', schedule)
  window.addEventListener('orientationchange', settle)
  window.addEventListener('pageshow', settle)
  document.addEventListener('focusin', schedule)
  document.addEventListener('focusout', settle)
  document.addEventListener('visibilitychange', onVisible)
  measure()

  return () => {
    vv?.removeEventListener('resize', schedule)
    vv?.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', schedule)
    window.removeEventListener('orientationchange', settle)
    window.removeEventListener('pageshow', settle)
    document.removeEventListener('focusin', schedule)
    document.removeEventListener('focusout', settle)
    document.removeEventListener('visibilitychange', onVisible)
    timers.forEach(clearTimeout)
    if (raf) cancelAnimationFrame(raf)
  }
}

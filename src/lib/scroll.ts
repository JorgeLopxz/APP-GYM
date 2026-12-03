/**
 * El scroll de la app vive en un contenedor interno (`#scroller`), no en el
 * documento: así la barra de pestañas no puede descolocarse en iOS.
 */
export function scroller(): HTMLElement | null {
  return document.getElementById('scroller')
}

export function scrollPos(): number {
  return scroller()?.scrollTop ?? 0
}

export function scrollToTop(smooth = false): void {
  scroller()?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' })
}

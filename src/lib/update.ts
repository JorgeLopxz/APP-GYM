import { registerSW } from 'virtual:pwa-register'
import { toast } from '../components/dialogs'

/**
 * Actualizaciones de la app. Antes se recargaba sola en cuanto había versión
 * nueva, aunque estuvieras a mitad de una serie. Ahora espera a un buen momento:
 * recién abierta, o cuando la dejas en segundo plano sin nada a medias.
 */

const FRESH_MS = 4000
const RECHECK_MS = 30 * 60 * 1000

const busy = () =>
  document.querySelector('.sheet-root:not(.sheet-ghost), .dialog-root') !== null ||
  document.activeElement?.matches?.('input, textarea') === true

export function initUpdates(): void {
  const openedAt = performance.now()
  let waiting = false
  let lastCheck = Date.now()

  const apply = () => void updateSW(true)

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      if ((performance.now() - openedAt < FRESH_MS || document.hidden) && !busy()) {
        apply()
        return
      }
      toast('Nueva versión lista', { action: { label: 'Actualizar', run: apply }, ms: 9000 })
    },
    onRegisteredSW(_url, reg) {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (waiting && !busy()) apply()
        } else if (reg && Date.now() - lastCheck > RECHECK_MS) {
          // una PWA puede pasar días sin recargarse: mira si hay versión nueva
          lastCheck = Date.now()
          reg.update().catch(() => {})
        }
      })
    }
  })
}

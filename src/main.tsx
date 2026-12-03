import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { initUpdates } from './lib/update'
import { initViewport } from './lib/viewport'
import './index.css'

initUpdates()
initViewport()

// Safari en iOS solo aplica los estilos :active (la animación de pulsar) si la
// página tiene algún listener de touchstart
document.addEventListener('touchstart', () => {}, { passive: true })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)

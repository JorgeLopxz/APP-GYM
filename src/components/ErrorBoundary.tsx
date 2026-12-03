import { Component, type ReactNode } from 'react'

/** Si una pantalla falla, los datos siguen a salvo: ofrece recargar y copiarlos. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  private download = () => {
    const raw = localStorage.getItem('hierro-data-v1')
    if (!raw) return
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'hierro-rescate.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="crash" role="alert">
        <h1>Algo ha fallado</h1>
        <p>
          Tus entrenos siguen guardados en este móvil. Prueba a recargar; si se repite, guarda una
          copia.
        </p>
        <button type="button" className="btn btn-filled btn-lg" onClick={() => location.reload()}>
          Recargar
        </button>
        <button type="button" className="btn btn-gray" onClick={this.download}>
          Guardar copia de mis datos
        </button>
        <code>{this.state.error.message}</code>
      </div>
    )
  }
}

import { describe, expect, it } from 'vitest'
import { viewportMetrics } from './viewport'

const base = { innerHeight: 844, vvHeight: 844, vvTop: 0, scale: 1, editing: false }

describe('área visible', () => {
  it('sin teclado', () =>
    expect(viewportMetrics(base)).toEqual({ height: 844, top: 0, keyboard: false }))
  it('con teclado de iOS', () =>
    expect(viewportMetrics({ ...base, vvHeight: 508, vvTop: 90, editing: true })).toEqual({ height: 508, top: 90, keyboard: true }))
  it('ignora el desplazamiento que iOS deja colgado al cerrar el teclado', () =>
    expect(viewportMetrics({ ...base, vvTop: 24 })).toEqual({ height: 844, top: 0, keyboard: false }))
  it('la barra de Safari no es un teclado', () =>
    expect(viewportMetrics({ ...base, vvHeight: 760, editing: true })!.keyboard).toBe(false))
  it('con zoom de pellizco no toca nada', () =>
    expect(viewportMetrics({ ...base, vvHeight: 400, scale: 2, editing: true })).toBeNull())
})

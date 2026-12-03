import { describe, expect, it } from 'vitest'
import { platesFor } from './plates'

describe('discos por lado', () => {
  it('100 kg con barra de 20', () => expect(platesFor(100, 20)).toEqual({ perSide: [25, 15], missing: 0 }))
  it('decimales exactos', () => expect(platesFor(22.5, 20)).toEqual({ perSide: [1.25], missing: 0 }))
  it('avisa de lo que falta', () => expect(platesFor(101, 20)).toEqual({ perSide: [25, 15], missing: 1 }))
  it('menos que la barra', () => expect(platesFor(10, 20)).toEqual({ perSide: [], missing: 0 }))
})

/** Discos habituales en un gimnasio, en kilos. */
export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25]

/**
 * Discos por lado para llegar a un peso total con una barra dada. `missing` es
 * lo que no se puede montar (sobra respecto al total pedido).
 */
export function platesFor(
  total: number,
  bar: number,
  available: number[] = PLATES
): { perSide: number[]; missing: number } {
  // en gramos: con decimales, 1,25 × 2 no siempre da lo que debe
  let rest = Math.round(((total - bar) / 2) * 1000)
  const perSide: number[] = []
  if (rest < 0) return { perSide, missing: 0 }
  for (const plate of [...available].sort((a, b) => b - a)) {
    const g = Math.round(plate * 1000)
    while (rest >= g) {
      perSide.push(plate)
      rest -= g
    }
  }
  return { perSide, missing: (rest * 2) / 1000 }
}

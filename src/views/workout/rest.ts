/** Descansos que se pueden fijar a un ejercicio; 0 = el general. */
export const REST_OPTIONS = [
  { value: '0', label: 'El general' },
  ...[45, 60, 90, 120, 150, 180, 240, 300].map((s) => ({
    value: String(s),
    label: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }))
]

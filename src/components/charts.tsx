import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Barras de una sola serie. Se leen tocando, arrastrando o con las flechas. */
export function BarChart(props: {
  points: { label: string; value: number; detail?: string }[]
  format: (v: number) => string
  ariaLabel: string
}) {
  const { points, format, ariaLabel } = props
  const [selected, setSelected] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const sel = Math.min(selected ?? points.length - 1, points.length - 1)
  const max = Math.max(1, ...points.map((p) => p.value))
  const signature = points.map((p) => p.value).join(',')
  useEffect(() => setSelected(null), [signature])

  const pick = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const i = Math.floor(((clientX - box.left) / box.width) * points.length)
    setSelected(Math.max(0, Math.min(points.length - 1, i)))
  }
  const current = points[sel]
  if (!current) return null

  return (
    <div className="chart">
      <div className="chart-readout" aria-live="polite">
        <span className="chart-value">{format(current.value)}</span>
        <span className="chart-date">
          {current.label}
          {current.detail ? ` · ${current.detail}` : ''}
        </span>
      </div>
      <div
        ref={ref}
        className="bars"
        role="img"
        tabIndex={0}
        aria-label={`${ariaLabel}. Usa las flechas para recorrerla.`}
        data-no-drag
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          pick(e.clientX)
        }}
        onPointerMove={(e) => {
          if (e.buttons || e.pointerType !== 'mouse') pick(e.clientX)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setSelected(Math.max(0, sel - 1))
          if (e.key === 'ArrowRight') setSelected(Math.min(points.length - 1, sel + 1))
        }}
      >
        {points.map((p, i) => (
          <span key={i} className={`bar-slot ${i === sel ? 'is-selected' : ''}`}>
            <span
              className="bar"
              style={{ height: p.value > 0 ? `max(4px, ${(p.value / max) * 100}%)` : '2px' }}
            />
          </span>
        ))}
      </div>
      <div className="bars-axis" aria-hidden="true">
        <span>{points[0].label}</span>
        <span>{points[points.length - 1].label}</span>
      </div>
    </div>
  )
}

/** Mapa de actividad: una columna por semana, una casilla por día. */
export function ActivityGrid(props: {
  /** YYYY-MM-DD → intensidad 0..1 */
  days: Map<string, number>
  weeks: number
  keyOf: (d: Date) => string
  start: Date
  ariaLabel: string
}) {
  const { days, weeks, keyOf, start, ariaLabel } = props
  const today = new Date()
  const cells: ReactNode[] = []
  const months: { col: number; label: string }[] = []
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const date = new Date(start)
      date.setDate(start.getDate() + w * 7 + d)
      if (d === 0 && (w === 0 || date.getDate() <= 7)) {
        months.push({ col: w, label: date.toLocaleDateString('es-ES', { month: 'short' }) })
      }
      const v = days.get(keyOf(date)) ?? 0
      const level = v <= 0 ? 0 : v < 0.34 ? 1 : v < 0.67 ? 2 : 3
      cells.push(
        <i
          key={`${w}-${d}`}
          className={date > today ? 'is-future' : `l${level}`}
          style={{ gridColumn: w + 1, gridRow: d + 1 }}
        />
      )
    }
  }
  // dos meses pegados se pisan: se queda el segundo
  const shown = months.filter((m, i) => !months[i + 1] || months[i + 1].col - m.col > 2)
  return (
    <div className="activity" role="img" aria-label={ariaLabel}>
      <div className="activity-months" aria-hidden="true">
        {shown.map((m) => (
          <span key={m.col} style={{ left: `${(m.col / weeks) * 100}%` }}>
            {m.label}
          </span>
        ))}
      </div>
      <div className="activity-grid" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {cells}
      </div>
      <div className="activity-legend" aria-hidden="true">
        Menos <i className="l0" />
        <i className="l1" />
        <i className="l2" />
        <i className="l3" /> Más
      </div>
    </div>
  )
}

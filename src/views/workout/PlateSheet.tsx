import { useState, type CSSProperties } from 'react'
import { fmtWeight } from '../../lib/stats'
import { platesFor } from '../../lib/plates'
import { NumberField, Row, Section, Segmented, Sheet } from '../../components/ui'

const BAR_KEY = 'hierro-barra-v1'

function savedBar(): number {
  const n = Number(localStorage.getItem(BAR_KEY))
  return [0, 10, 15, 20].includes(n) && localStorage.getItem(BAR_KEY) !== null ? n : 20
}

/** Qué discos poner a cada lado de la barra. */
export function PlateSheet(props: { name: string; weight: number; onClose: () => void }) {
  const [weight, setWeight] = useState(props.weight)
  const [bar, setBar] = useState(savedBar)
  const { perSide, missing } = platesFor(weight, bar)

  const counts = new Map<number, number>()
  for (const p of perSide) counts.set(p, (counts.get(p) ?? 0) + 1)

  return (
    <Sheet onClose={props.onClose} title="Discos por lado">
      <div className="plates" role="img" aria-label={`Por lado: ${perSide.map((p) => fmtWeight(p)).join(', ') || 'sin discos'}`}>
        <span className="plates-bar" aria-hidden="true" />
        {perSide.map((p, i) => (
          <span key={i} className="plate" style={{ '--kg': p } as CSSProperties}>
            {fmtWeight(p)}
          </span>
        ))}
        <span className="plates-tip" aria-hidden="true" />
      </div>
      <Section
        footer={
          weight < bar
            ? 'El peso es menor que el de la barra.'
            : missing > 0
              ? `Con estos discos te quedas ${fmtWeight(missing)} kg por debajo.`
              : undefined
        }
      >
        <Row
          title="Peso total"
          subtitle={props.name}
          accessory={<NumberField value={weight} step={2.5} onChange={setWeight} ariaLabel="Peso total en kilos" />}
        />
        {[...counts].map(([p, n]) => (
          <Row key={p} title={`${fmtWeight(p)} kg`} detail={`${n} por lado`} />
        ))}
      </Section>
      <Section title="Barra" bare>
        <Segmented
          ariaLabel="Peso de la barra"
          value={String(bar)}
          onChange={(v) => {
            setBar(Number(v))
            localStorage.setItem(BAR_KEY, v)
          }}
          options={[
            { value: '20', label: '20 kg' },
            { value: '15', label: '15 kg' },
            { value: '10', label: '10 kg' },
            { value: '0', label: 'Sin barra' }
          ]}
        />
      </Section>
    </Sheet>
  )
}

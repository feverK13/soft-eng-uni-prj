import { pad } from '../lib/utils'

type Props = {
  minutes: number // відпрацьовано хвилин
  normMinutes?: number // норма за день, за замовчуванням 8 годин
}

const SEGMENTS = 8

// Комірка «години»: число H:MM + шкала з 8 сегментів (кожен = 1/8 норми).
// Сегменти: on — повна година, part — неповна, over — понаднормовий (зелений). Кольори — .bar у theme.css.
export function HoursCell({ minutes, normMinutes = 480 }: Props) {
  const step = normMinutes / SEGMENTS
  const label = `${Math.floor(minutes / 60)}:${pad(Math.round(minutes % 60))}`

  const segments = Array.from({ length: SEGMENTS }, (_, i) => {
    const full = minutes >= (i + 1) * step
    const partial = minutes > i * step
    if (full) return i === SEGMENTS - 1 && minutes > normMinutes ? 'over' : 'on'
    return partial ? 'part' : ''
  })

  return (
    <span className="hrs" title={`${label} з норми ${Math.floor(normMinutes / 60)}:00`}>
      {label}
      <span className="bar" aria-hidden>
        {segments.map((s, i) => (
          <i key={i} className={s} />
        ))}
      </span>
    </span>
  )
}

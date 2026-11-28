type Datum = {
  label: string
  value: number
  detail?: string
  color?: string
}

type ChartProps = {
  data: Datum[]
  ariaLabel: string
}

const palette = ['#16a34a', '#22c55e', '#0ea5e9', '#f59e0b', '#8b5cf6', '#14b8a6', '#ef4444', '#a16207']

function EmptyChart({ label }: { label: string }) {
  return <p className="admin-muted">{label}</p>
}

export function BarChart({ data, ariaLabel, color = '#16a34a', height = 160 }: ChartProps & { color?: string; height?: number }) {
  if (!data.length) return <EmptyChart label="No activity to chart yet." />
  const width = 600
  const max = Math.max(1, ...data.map((item) => item.value))
  const slot = width / data.length
  const barWidth = Math.max(3, Math.min(40, slot * 0.6))
  const step = Math.max(1, Math.ceil(data.length / 8))
  return (
    <div className="chart">
      <svg className="chart__svg" viewBox={`0 0 ${width} ${height + 30}`} role="img" aria-label={ariaLabel}>
        <line className="chart__axis" x1="0" y1={height + 0.5} x2={width} y2={height + 0.5} />
        {data.map((item, index) => {
          const barHeight = Math.max(1, Math.round((item.value / max) * (height - 8)))
          const x = index * slot + (slot - barWidth) / 2
          const y = height - barHeight
          return (
            <g key={`${item.label}-${index}`}>
              <rect x={x} y={y} width={barWidth} height={barHeight} rx="3" fill={item.color ?? color}>
                <title>{`${item.label}: ${item.value}`}</title>
              </rect>
              {index % step === 0 ? <text className="chart__label" x={x + barWidth / 2} y={height + 17} textAnchor="middle">{item.label}</text> : null}
              {data.length <= 10 && item.value > 0 ? <text className="chart__value" x={x + barWidth / 2} y={y - 4} textAnchor="middle">{item.value}</text> : null}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function TrendChart({ data, ariaLabel, color = '#16a34a' }: ChartProps & { color?: string }) {
  if (!data.length) return <EmptyChart label="No trend data yet." />
  const width = 600
  const height = 170
  const left = 32
  const right = 8
  const top = 12
  const bottom = 26
  const plotWidth = width - left - right
  const plotHeight = height - top - bottom
  const max = Math.max(1, ...data.map((item) => item.value))
  const xAt = (index: number) => left + (data.length === 1 ? plotWidth / 2 : (index / (data.length - 1)) * plotWidth)
  const yAt = (value: number) => top + plotHeight - (value / max) * plotHeight
  const points = data.map((item, index) => `${xAt(index)},${yAt(item.value)}`).join(' ')
  const area = `${left},${top + plotHeight} ${points} ${xAt(data.length - 1)},${top + plotHeight}`
  const step = Math.max(1, Math.ceil(data.length / 8))
  return (
    <div className="chart">
      <svg className="chart__svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
        {[0, 0.5, 1].map((fraction) => {
          const y = top + plotHeight - fraction * plotHeight
          return (
            <g key={fraction}>
              <line className="chart__grid" x1={left} y1={y} x2={width - right} y2={y} />
              <text className="chart__label" x={left - 6} y={y + 4} textAnchor="end">{Math.round(max * fraction)}</text>
            </g>
          )
        })}
        <polygon points={area} fill={color} opacity="0.12" />
        <polyline points={points} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {data.map((item, index) => (
          <g key={`${item.label}-${index}`}>
            <circle cx={xAt(index)} cy={yAt(item.value)} r="3.5" fill={color}>
              <title>{`${item.label}: ${item.value}`}</title>
            </circle>
            {index % step === 0 ? <text className="chart__label" x={xAt(index)} y={height - 5} textAnchor="middle">{item.label}</text> : null}
          </g>
        ))}
      </svg>
    </div>
  )
}

export function DonutChart({ data, ariaLabel, unit = 'events' }: ChartProps & { unit?: string }) {
  const total = data.reduce((sum, item) => sum + item.value, 0)
  if (!total) return <EmptyChart label={`No ${unit} to chart yet.`} />
  const radius = 54
  const circumference = 2 * Math.PI * radius
  return (
    <div className="chart-donut">
      <svg className="chart-donut__svg" viewBox="0 0 140 140" role="img" aria-label={ariaLabel}>
        <g transform="rotate(-90 70 70)">
          <circle cx="70" cy="70" r={radius} fill="none" stroke="#e2ebe1" strokeWidth="20" />
          {data.map((item, index) => {
            const length = (item.value / total) * circumference
            const start = data.slice(0, index).reduce((sum, prior) => sum + (prior.value / total) * circumference, 0)
            return (
              <circle
                key={`${item.label}-${index}`}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={item.color ?? palette[index % palette.length]}
                strokeWidth="20"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-start}
              >
                <title>{`${item.label}: ${item.value}`}</title>
              </circle>
            )
          })}
        </g>
        <text className="chart-donut__total" x="70" y="66" textAnchor="middle">{total}</text>
        <text className="chart-donut__unit" x="70" y="82" textAnchor="middle">{unit}</text>
      </svg>
      <ul className="chart-legend">
        {data.map((item, index) => (
          <li key={`${item.label}-${index}`}>
            <span className="chart-legend__dot" style={{ background: item.color ?? palette[index % palette.length] }} />
            <span className="chart-legend__label">{item.label}</span>
            <strong>{item.value}</strong>
            <small>{Math.round((item.value / total) * 100)}%</small>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function HorizontalBars({ data, ariaLabel }: ChartProps) {
  if (!data.length) return <EmptyChart label="No activity to chart yet." />
  const max = Math.max(1, ...data.map((item) => item.value))
  return (
    <div className="chart-bars" role="list" aria-label={ariaLabel}>
      {data.map((item, index) => (
        <div className="chart-bar-row" role="listitem" key={`${item.label}-${index}`}>
          <span className="chart-bar-row__label">{item.label}</span>
          <span className="chart-bar-row__track">
            <span
              className="chart-bar-row__fill"
              style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: item.color ?? palette[index % palette.length] }}
            />
          </span>
          <strong>{item.value}</strong>
          {item.detail ? <small>{item.detail}</small> : null}
        </div>
      ))}
    </div>
  )
}

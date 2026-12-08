import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { LineChart, Line, ResponsiveContainer } from 'recharts'
import { useCountUp, ZENITH_KPI_COUNT_UP_MS } from '../../hooks/useCountUp'
import { useChartColors } from '../../hooks/useChartColors'
import type { ZenithKpiItem } from './zenithKpi'
import type { LucideIcon } from 'lucide-react'

function formatDisplay(item: ZenithKpiItem, animated: number): string {
  switch (item.format) {
    case 'currency':
      return `₹${Math.round(animated).toLocaleString('en-IN')}`
    case 'capacity':
      return `${Math.round(animated)} kW`
    case 'percent':
      return `${animated.toFixed(1)}%`
    default:
      return Math.round(animated).toLocaleString('en-IN')
  }
}

function sparklineTrendUp(sparkline: number[]): boolean | null {
  if (sparkline.length < 2) return null
  const a = sparkline[0] ?? 0
  const b = sparkline[sparkline.length - 1] ?? 0
  return b >= a
}

export default function KPICard({
  item,
  index,
  icon: Icon,
  to,
  onClick,
}: {
  item: ZenithKpiItem
  index: number
  icon: LucideIcon
  /** When set, the whole tile navigates (e.g. legacy deep links) */
  to?: string
  /** When set, opens quick drawer / in-app action instead of navigating (takes precedence over `to`) */
  onClick?: () => void
}) {
  const c = useChartColors()
  const target =
    item.format === 'percent' && item.key === 'conversion' ? item.value : item.value

  const animated = useCountUp(target, ZENITH_KPI_COUNT_UP_MS, item.format === 'percent' ? 1 : 0)

  const spark = item.sparkline.length ? item.sparkline : [0, 0, 0, 0, 0, 0, 0]
  const sparkData = spark.map((v, i) => ({ i, v }))
  const up = sparklineTrendUp(spark)
  const lineColor = up === false ? c.red : c.gold

  const change = item.changePct
  const showBadge = change != null && !Number.isNaN(change)
  const positive = showBadge && change! > 0
  const negative = showBadge && change! < 0

  const inner = (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className={`zenith-kpi-card relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-xl border border-[color:var(--border-card)] bg-[color:var(--bg-card)] p-3 shadow-[var(--shadow-card)] ring-1 ring-[color:var(--border-default)] sm:p-3.5 group transition-[box-shadow,transform,border-color] duration-200 ease-out hover:-translate-y-px hover:border-[color:var(--border-strong)]${to || onClick ? ' zenith-kpi-card--drill cursor-pointer' : ''}`}
    >
      <div
        className="zenith-kpi-card__blob pointer-events-none absolute -top-8 -right-8 w-28 h-28 rounded-full opacity-[0.12] blur-2xl transition-opacity duration-300 group-hover:opacity-[0.18]"
        style={{ background: 'radial-gradient(circle, color-mix(in_srgb,var(--accent-gold) 55%, transparent) 0%, transparent 70%)' }}
      />

      {showBadge ? (
        <div
          className="absolute top-2.5 right-2.5 z-10 text-[9px] font-bold tabular-nums tracking-tight"
          style={{ color: positive ? c.teal : negative ? c.red : c.axisText }}
        >
          {positive ? '▲' : negative ? '▼' : '—'} {Math.abs(change!).toFixed(1)}%
        </div>
      ) : null}

      <div className={`relative flex shrink-0 items-start gap-2 mb-1.5 ${showBadge ? 'pr-14' : 'pr-2'}`}>
        <div className="p-1.5 rounded-lg bg-[color:var(--bg-surface)] border border-[color:var(--border-default)] shrink-0">
          <Icon className="w-[18px] h-[18px] text-[color:var(--accent-gold)]" strokeWidth={2} />
        </div>
      </div>

      <p className="zenith-kpi-value relative shrink-0 text-lg tabular-nums leading-tight text-[color:var(--text-primary)] sm:text-xl">
        {formatDisplay(item, animated)}
        {item.projectCount != null ? (
          <span className="ml-1 text-[0.72em] font-semibold text-[color:var(--text-secondary)]">
            ({item.projectCount.toLocaleString('en-IN')})
          </span>
        ) : null}
      </p>
      <p className="zenith-kpi-label mt-1 line-clamp-2 shrink-0 text-[12px] font-semibold uppercase leading-tight tracking-wider text-[color:var(--text-secondary)] min-[744px]:text-[10px]">
        {item.label}
      </p>
      {to || onClick ? (
        <p className="zenith-kpi-drill-hint mt-1 shrink-0 text-[9px] font-semibold text-[color:var(--accent-teal)] opacity-80 group-hover:opacity-100">
          Opens list →
        </p>
      ) : null}

      <div className="mt-auto zenith-kpi-card__sparkline h-8 w-full pt-2 opacity-[0.88] transition-opacity duration-200 group-hover:opacity-100 sm:h-9">
        <ResponsiveContainer width="100%" height={36} minWidth={0}>
          <LineChart data={sparkData} margin={{ top: 2, right: 2, left: 2, bottom: 2 }}>
            <Line
              type="monotone"
              dataKey="v"
              stroke={lineColor}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </motion.div>
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="block h-full min-w-0 w-full rounded-xl border-0 bg-transparent p-0 text-left touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-gold-border)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--bg-page)]"
        aria-label={`Open list: ${item.label}`}
      >
        {inner}
      </button>
    )
  }

  if (to) {
    return (
      <Link
        to={to}
        className="block h-full min-w-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-gold-border)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--bg-page)]"
        aria-label={`View projects: ${item.label}`}
      >
        {inner}
      </Link>
    )
  }

  return inner
}

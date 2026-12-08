import type { ReactNode } from 'react'
import ZenithExploreHint from './ZenithExploreHint'

export default function ChartPanel({
  title,
  subtitle,
  children,
  className = '',
  contentClassName = '',
  showExploreHint,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  className?: string
  /** Merged into the chart/content area wrapper (e.g. `min-h-0 flex-1 relative` for fill-height Recharts). */
  contentClassName?: string
  /** When set, shows a subtle “click to explore” cue next to the title (Zenith drill-down). */
  showExploreHint?: boolean
}) {
  return (
    <div
      className={`zenith-chart-panel rounded-xl border border-[color:var(--border-card)] bg-[color:var(--bg-card)] p-3 shadow-[var(--shadow-card)] ring-1 ring-[color:var(--border-default)] sm:p-4 min-h-0 flex flex-col max-lg:overflow-visible ${className}`}
    >
      <div className="mb-2 sm:mb-2.5 shrink-0 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="zenith-display text-sm sm:text-[15px] font-semibold text-[color:var(--text-primary)] tracking-tight">
            {title}
          </h3>
          {subtitle ? (
            <p className="text-[12px] text-[color:var(--text-muted)] mt-0.5 leading-snug min-[744px]:text-[11px]">
              {subtitle}
            </p>
          ) : null}
        </div>
        {showExploreHint ? <ZenithExploreHint /> : null}
      </div>
      <div
        className={
          contentClassName.trim()
            ? `zenith-chart-slot flex-1 min-w-0 ${contentClassName}`.trim()
            : 'zenith-chart-slot flex-1 min-h-[220px] min-w-0'
        }
      >
        {children}
      </div>
    </div>
  )
}

/** Shaped loading placeholders for Zenith overview panels (not generic blocks). */

export function ZenithKpiSkeletonGrid({ count = 6 }: { count?: number }) {
  const row1 = Math.min(4, count)
  const row2 = Math.max(0, count - 4)
  const row2Class =
    row2 >= 5
      ? 'grid w-full grid-cols-2 gap-2.5 sm:gap-3 min-[744px]:grid-cols-3 lg:grid-cols-5'
      : row2 === 4
        ? 'grid w-full grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4'
        : row2 > 0
          ? 'grid w-full grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3'
          : ''

  const tile = (i: number) => (
    <div
      key={i}
      className="zenith-skeleton zenith-skeleton-kpi relative flex min-h-[7.5rem] w-full min-w-0 flex-col overflow-hidden rounded-xl border border-[color:var(--border-card)] p-3 ring-1 ring-[color:var(--border-default)] sm:min-h-[8rem] sm:p-3.5"
      aria-hidden
    >
      <div className="mb-1.5 h-8 w-8 shrink-0 rounded-lg bg-[color:color-mix(in_srgb,var(--bg-badge)_55%,transparent)]" />
      <div className="h-5 w-[4.5rem] shrink-0 rounded-md bg-[color:color-mix(in_srgb,var(--bg-badge)_70%,transparent)] sm:h-6" />
      <div className="mt-1.5 h-3 w-24 max-w-full shrink-0 rounded-md bg-[color:color-mix(in_srgb,var(--bg-badge)_50%,transparent)]" />
      <div className="mt-auto h-8 w-full shrink-0 rounded-md bg-[color:color-mix(in_srgb,var(--bg-badge)_40%,transparent)] sm:h-9" />
    </div>
  )

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <div className="grid w-full grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {Array.from({ length: row1 }, (_, i) => tile(i))}
      </div>
      {row2 > 0 ? (
        <div className={row2Class}>{Array.from({ length: row2 }, (_, i) => tile(i + row1))}</div>
      ) : null}
    </div>
  )
}

export function ZenithOverviewPairSkeleton() {
  return (
    <div className="grid w-full grid-cols-1 gap-3 min-[744px]:grid-cols-2 min-[744px]:gap-4">
      <div className="zenith-skeleton zenith-skeleton-overview-panel rounded-xl min-h-[18rem] min-[744px]:min-h-[22rem]" />
      <div className="zenith-skeleton zenith-skeleton-overview-panel rounded-xl min-h-[18rem] min-[744px]:min-h-[22rem]" />
    </div>
  )
}

export function ZenithHitListPanelSkeleton() {
  return (
    <div className="zenith-skeleton zenith-skeleton-hit-list flex h-full min-h-[18rem] flex-col rounded-xl p-3 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 space-y-2">
          <div className="h-4 w-32 rounded-md bg-[color:color-mix(in_srgb,var(--bg-badge)_70%,transparent)]" />
          <div className="h-3 w-48 max-w-full rounded-md bg-[color:color-mix(in_srgb,var(--bg-badge)_55%,transparent)]" />
        </div>
        <div className="h-6 w-16 rounded-full bg-[color:color-mix(in_srgb,var(--bg-badge)_55%,transparent)]" />
      </div>
      <div className="mt-4 flex-1 space-y-2">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-10 rounded-lg bg-[color:color-mix(in_srgb,var(--bg-badge)_45%,transparent)]"
          />
        ))}
      </div>
    </div>
  )
}

export function ZenithFunnelSkeleton() {
  return (
    <div className="zenith-skeleton zenith-skeleton-funnel rounded-xl p-4 min-h-[12rem]">
      <div className="mb-3 h-4 w-24 rounded-md bg-[color:color-mix(in_srgb,var(--bg-badge)_60%,transparent)]" />
      <div className="h-28 rounded-lg bg-[color:color-mix(in_srgb,var(--bg-badge)_40%,transparent)]" />
    </div>
  )
}

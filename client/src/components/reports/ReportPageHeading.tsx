import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'

/** Shared report pack title: back control + REPORTS eyebrow + h1 (+ optional subtitle). */
export default function ReportPageHeading({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Link
        to="/reports"
        className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[color:var(--border-default)] text-[color:var(--text-muted)] hover:text-[color:var(--text-primary)] print:hidden"
        aria-label="Back to Reports"
      >
        <ChevronLeft className="h-4 w-4" />
      </Link>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wide text-[color:var(--text-muted)]">
          Reports
        </p>
        <h1 className="zenith-display text-xl font-bold tracking-tight text-[color:var(--text-primary)] sm:text-2xl">
          {title}
        </h1>
        {children}
      </div>
    </div>
  )
}

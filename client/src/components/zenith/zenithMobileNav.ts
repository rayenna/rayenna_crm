import type { LucideIcon } from 'lucide-react'
import { BarChart3, LayoutGrid, MoreHorizontal, Target, TrendingUp } from 'lucide-react'
import { ZenithAskIcon } from './zenithAskIcon'
import { UserRole } from '../../types'

export type ZenithMobileTab = 'overview' | 'ask' | 'pipeline' | 'charts' | 'more'

export type ZenithMobileNavItem = {
  id: ZenithMobileTab
  label: string
  icon: LucideIcon
}

export function getZenithMobileNavItems(
  role: UserRole,
  opts?: { showHitList?: boolean; showAsk?: boolean },
): ZenithMobileNavItem[] {
  const showHit =
    opts?.showHitList ??
    (role === UserRole.SALES || role === UserRole.MANAGEMENT || role === UserRole.ADMIN)
  const showAsk =
    opts?.showAsk ??
    (role === UserRole.SALES ||
      role === UserRole.MANAGEMENT ||
      role === UserRole.ADMIN ||
      role === UserRole.OPERATIONS ||
      role === UserRole.FINANCE)

  const askItem: ZenithMobileNavItem = { id: 'ask', label: 'Ask', icon: ZenithAskIcon }

  switch (role) {
    case UserRole.SALES:
    case UserRole.MANAGEMENT:
    case UserRole.ADMIN:
      return [
        { id: 'overview', label: showHit ? 'Today' : 'KPIs', icon: TrendingUp },
        ...(showAsk ? [askItem] : []),
        { id: 'pipeline', label: 'Pipeline', icon: Target },
        { id: 'charts', label: 'Charts', icon: BarChart3 },
        // P2: role-clear label (was catch-all “More”)
        { id: 'more', label: 'Segments', icon: MoreHorizontal },
      ]
    case UserRole.OPERATIONS:
      return [
        { id: 'overview', label: 'KPIs', icon: TrendingUp },
        ...(showAsk ? [askItem] : []),
        { id: 'pipeline', label: 'Ops', icon: Target },
        { id: 'charts', label: 'Charts', icon: BarChart3 },
      ]
    case UserRole.FINANCE:
      return [
        { id: 'overview', label: 'KPIs', icon: TrendingUp },
        ...(showAsk ? [askItem] : []),
        { id: 'pipeline', label: 'Payments', icon: Target },
        { id: 'charts', label: 'Charts', icon: BarChart3 },
        { id: 'more', label: 'Mix', icon: MoreHorizontal },
      ]
    default:
      return [
        { id: 'overview', label: 'Overview', icon: LayoutGrid },
        ...(showAsk ? [askItem] : []),
        { id: 'pipeline', label: 'Pipeline', icon: Target },
        { id: 'charts', label: 'Charts', icon: BarChart3 },
      ]
  }
}

/** First scroll anchor when landing on a mobile tab (desktop ignores tabs). */
export function zenithMobileTabScrollId(
  tab: ZenithMobileTab,
  _role: UserRole,
  _opts?: { showHitList?: boolean },
): string {
  switch (tab) {
    case 'overview':
      return 'zenith-kpis'
    case 'ask':
      return 'zenith-ask-surface'
    case 'pipeline':
      return _role === UserRole.FINANCE ? 'zenith-focus' : 'zenith-funnel'
    case 'charts':
      return 'zenith-charts'
    case 'more':
      if (_role === UserRole.FINANCE || _role === UserRole.OPERATIONS) {
        return 'zenith-segments'
      }
      return 'zenith-segments'
    default:
      return 'zenith-kpis'
  }
}

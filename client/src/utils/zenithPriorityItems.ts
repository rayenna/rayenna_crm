import { UserRole } from '../types'

export type ZenithPrioritySeverity = 'critical' | 'warn' | 'neutral'

export type ZenithPriorityItem = {
  id: string
  label: string
  scrollTargetId: string
  severity?: ZenithPrioritySeverity
}

export const ZENITH_PRIORITY_TARGETS = {
  hitList: 'zenith-hit-list',
  attention: 'zenith-things-needing-attention',
  paymentRadar: 'zenith-payment-radar',
  focus: 'zenith-focus',
  funnel: 'zenith-funnel',
  todaysPlan: 'zenith-todays-plan',
} as const

/** Verb-led chips so “Needs you” reads as actions (P1). */
export function buildExecutivePriorityItems(args: {
  hitListCount: number
  hitListAllClear: boolean
  dataSenseCount: number
  brandGapCount: number
  overdueCount?: number
  role: UserRole
}): ZenithPriorityItem[] {
  const items: ZenithPriorityItem[] = []

  if (!args.hitListAllClear && args.hitListCount > 0) {
    const n = args.hitListCount
    items.push({
      id: 'hit-list',
      label: n === 1 ? 'Chase 1 deal' : `Chase ${n} deals`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.hitList,
      severity: 'critical',
    })
  }

  const reviewCount = args.dataSenseCount
  if (reviewCount > 0) {
    items.push({
      id: 'data-sense',
      label: reviewCount === 1 ? 'Review 1 project' : `Review ${reviewCount} projects`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.attention,
      severity: 'warn',
    })
  } else if (args.brandGapCount > 0) {
    const n = args.brandGapCount
    items.push({
      id: 'brand-gaps',
      label: n === 1 ? 'Fix 1 brand gap' : `Fix ${n} brand gaps`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.attention,
      severity: 'warn',
    })
  }

  if (
    (args.role === UserRole.MANAGEMENT || args.role === UserRole.ADMIN) &&
    (args.overdueCount ?? 0) > 0
  ) {
    const n = args.overdueCount!
    items.push({
      id: 'overdue',
      label: n === 1 ? 'Collect 1 overdue' : `Collect ${n} overdue`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.paymentRadar,
      severity: 'critical',
    })
  }

  return items
}

export function buildFinancePriorityItems(args: {
  overdueCount: number
  pendingPaymentCount: number
}): ZenithPriorityItem[] {
  const items: ZenithPriorityItem[] = []
  if (args.overdueCount > 0) {
    const n = args.overdueCount
    items.push({
      id: 'overdue',
      label: n === 1 ? 'Collect 1 overdue' : `Collect ${n} overdue`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.paymentRadar,
      severity: 'critical',
    })
  }
  if (args.pendingPaymentCount > 0) {
    const n = args.pendingPaymentCount
    items.push({
      id: 'pending-pay',
      label: n === 1 ? 'Chase 1 pending pay' : `Chase ${n} pending pay`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.paymentRadar,
      severity: 'warn',
    })
  }
  return items
}

export function buildOperationsPriorityItems(args: {
  underInstallationCount: number
}): ZenithPriorityItem[] {
  if (args.underInstallationCount <= 0) return []
  const n = args.underInstallationCount
  return [
    {
      id: 'install',
      label: n === 1 ? 'Track 1 install' : `Track ${n} installs`,
      scrollTargetId: ZENITH_PRIORITY_TARGETS.focus,
      severity: 'neutral',
    },
  ]
}

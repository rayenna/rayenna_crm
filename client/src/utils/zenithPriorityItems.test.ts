import { describe, expect, it } from 'vitest'
import { UserRole } from '../types'
import {
  buildExecutivePriorityItems,
  buildFinancePriorityItems,
  buildOperationsPriorityItems,
} from './zenithPriorityItems'

describe('zenithPriorityItems verb labels', () => {
  it('labels executive actions as verbs', () => {
    const items = buildExecutivePriorityItems({
      hitListCount: 3,
      hitListAllClear: false,
      dataSenseCount: 2,
      brandGapCount: 0,
      overdueCount: 4,
      role: UserRole.ADMIN,
    })
    expect(items.map((i) => i.label)).toEqual([
      'Chase 3 deals',
      'Review 2 projects',
      'Collect 4 overdue',
    ])
  })

  it('labels finance and ops as verbs', () => {
    expect(
      buildFinancePriorityItems({ overdueCount: 1, pendingPaymentCount: 5 }).map((i) => i.label),
    ).toEqual(['Collect 1 overdue', 'Chase 5 pending pay'])
    expect(buildOperationsPriorityItems({ underInstallationCount: 6 })[0]?.label).toBe(
      'Track 6 installs',
    )
  })
})

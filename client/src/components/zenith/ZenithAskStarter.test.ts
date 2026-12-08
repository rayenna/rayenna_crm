import { describe, expect, it } from 'vitest'
import { buildZenithAskStarterList } from './ZenithAskStarter'

describe('buildZenithAskStarterList', () => {
  it('prefers favorites then examples without duplicates', () => {
    expect(
      buildZenithAskStarterList(
        ['Who should I call today?', 'My morning Ask'],
        ['My morning Ask', 'Chase unpaid under-install', 'Unpaid invoices'],
        3,
      ),
    ).toEqual(['Who should I call today?', 'My morning Ask', 'Chase unpaid under-install'])
  })

  it('fills from examples when favorites empty', () => {
    expect(buildZenithAskStarterList([], ['A', 'B', 'C', 'D'], 4)).toEqual(['A', 'B', 'C', 'D'])
  })
})

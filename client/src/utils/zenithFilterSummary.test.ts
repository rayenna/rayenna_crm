import { describe, expect, it } from 'vitest'
import {
  formatZenithAskFilterPillLabel,
  zenithAskFiltersAreActive,
} from './zenithFilterSummary'

describe('formatZenithAskFilterPillLabel', () => {
  it('says Across all years when no filters', () => {
    expect(formatZenithAskFilterPillLabel([], [], [])).toBe('Across all years')
    expect(formatZenithAskFilterPillLabel([], [], [], { phrase: 'All FYs' })).toBe(
      'Across all years',
    )
  })

  it('keeps specific FY labels', () => {
    expect(formatZenithAskFilterPillLabel(['FY 2025-26'], [], [])).toContain('FY 2025-26')
    expect(zenithAskFiltersAreActive(['FY 2025-26'], [], [])).toBe(true)
    expect(zenithAskFiltersAreActive([], [], [])).toBe(false)
  })
})

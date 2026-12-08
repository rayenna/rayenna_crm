/** Live command-bar dates for Ask (set while Zenith is mounted; empty elsewhere). */
export type ZenithAskDateFilters = {
  fy: string[]
  quarter: string[]
  month: string[]
}

const EMPTY: ZenithAskDateFilters = { fy: [], quarter: [], month: [] }

let current: ZenithAskDateFilters = EMPTY

export function setZenithAskDateFilters(next: ZenithAskDateFilters | null): void {
  current = next
    ? {
        fy: [...next.fy],
        quarter: [...next.quarter],
        month: [...next.month],
      }
    : EMPTY
}

export function getZenithAskDateFilters(): ZenithAskDateFilters {
  return current
}

/** Ask dock / panel → Zenith page clears FY/Qtr/Mo (P1). */
export const ZENITH_ASK_RESET_FILTERS_EVENT = 'zenith-ask-reset-filters'

export function requestZenithAskFilterReset(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(ZENITH_ASK_RESET_FILTERS_EVENT))
}

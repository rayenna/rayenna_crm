import { useEffect, useState } from 'react'

/**
 * Phone chrome (bottom nav, Ask tab): matches zenith.css phone band.
 * Tablet (744–1023) uses desktop Ask dock + full overview scroll — not phone chrome.
 */
export const ZENITH_PHONE_MQ = '(max-width: 743px)'

/** Compact charts / drawers (≤ lg): phone + tablet. */
export const ZENITH_NARROW_MQ = '(max-width: 1023px)'

export type ZenithLayoutMode = {
  /** ≤743px — bottom nav + Ask tab */
  phone: boolean
  /** 744–1023px — hybrid: no bottom nav, desktop Ask dock */
  tablet: boolean
  /** ≥1024px */
  desktop: boolean
  /**
   * @deprecated Prefer `phone` for chrome. Still true for phone+tablet (≤1023)
   * so chart/compositing call sites keep compact sizing.
   */
  narrow: boolean
}

function readLayout(): ZenithLayoutMode {
  if (typeof window === 'undefined') {
    return { phone: false, tablet: false, desktop: true, narrow: false }
  }
  const phone = window.matchMedia(ZENITH_PHONE_MQ).matches
  const narrow = window.matchMedia(ZENITH_NARROW_MQ).matches
  const tablet = narrow && !phone
  return { phone, tablet, desktop: !narrow, narrow }
}

/** Full Zenith layout mode (phone / tablet / desktop). */
export function useZenithLayoutMode(): ZenithLayoutMode {
  const [mode, setMode] = useState<ZenithLayoutMode>(() => readLayout())
  useEffect(() => {
    const phoneMq = window.matchMedia(ZENITH_PHONE_MQ)
    const narrowMq = window.matchMedia(ZENITH_NARROW_MQ)
    const sync = () => setMode(readLayout())
    sync()
    phoneMq.addEventListener('change', sync)
    narrowMq.addEventListener('change', sync)
    return () => {
      phoneMq.removeEventListener('change', sync)
      narrowMq.removeEventListener('change', sync)
    }
  }, [])
  return mode
}

/**
 * Compact viewport (phone + tablet, ≤1023). Use for chart sizing / drawers.
 * For bottom nav / Ask tab, use `useZenithLayoutMode().phone` instead.
 */
export function useZenithNarrowLayout(): boolean {
  return useZenithLayoutMode().narrow
}

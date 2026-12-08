import { useCallback, useEffect, useState } from 'react'
import { calendarYmdInTimeZone } from '../utils/istCalendar'
import { setLocalStorageItem } from '../lib/safeLocalStorage'

/** Legacy key from before per-user + IST dating — still honoured for today. */
export const BRIEFING_DISMISSED_LEGACY_KEY = 'zenith_briefing_dismissed_date'

/** After first dismiss / “don’t show today”, never auto-open again (manual ✦ Briefing only). */
export const BRIEFING_AUTO_OPEN_DONE_LEGACY_KEY = 'zenith_briefing_auto_open_done'

export function briefingStorageKey(userId: string): string {
  return `zenith_briefing_dismissed_date:${userId}`
}

export function briefingAutoOpenDoneKey(userId: string): string {
  return `zenith_briefing_auto_open_done:${userId}`
}

export function briefingTodayYmd(now = new Date()): string {
  return calendarYmdInTimeZone(now)
}

/**
 * Quiet first paint (post-P2 polish): auto-open only once ever per user.
 * After any dismiss, Command Bar ✦ Briefing is the only entry.
 */
export function shouldAutoOpenBriefing(
  dismissedYmd: string | null,
  todayYmd: string,
  opts?: { autoOpenDone?: boolean },
): boolean {
  if (opts?.autoOpenDone) return false
  // Legacy: already dismissed at least once (any day) → treat as done with auto-open.
  if (dismissedYmd) return false
  void todayYmd
  return true
}

function readLocal(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function removeLocal(key: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

export function readBriefingDismissedYmd(userId: string): string | null {
  return readLocal(briefingStorageKey(userId)) ?? readLocal(BRIEFING_DISMISSED_LEGACY_KEY)
}

export function markBriefingAutoOpenDone(userId: string): void {
  setLocalStorageItem(briefingAutoOpenDoneKey(userId), '1')
  setLocalStorageItem(BRIEFING_AUTO_OPEN_DONE_LEGACY_KEY, '1')
}

export function readBriefingAutoOpenDone(userId: string): boolean {
  return (
    readLocal(briefingAutoOpenDoneKey(userId)) === '1' ||
    readLocal(BRIEFING_AUTO_OPEN_DONE_LEGACY_KEY) === '1'
  )
}

export function rememberBriefingDismissedToday(userId: string, now = new Date()): void {
  const today = briefingTodayYmd(now)
  setLocalStorageItem(briefingStorageKey(userId), today)
  // Keep legacy key in sync so an older tab still sees today's dismiss.
  setLocalStorageItem(BRIEFING_DISMISSED_LEGACY_KEY, today)
  markBriefingAutoOpenDone(userId)
}

export function forgetBriefingDismissedToday(userId: string, now = new Date()): void {
  const today = briefingTodayYmd(now)
  if (readLocal(briefingStorageKey(userId)) === today) {
    removeLocal(briefingStorageKey(userId))
  }
  if (readLocal(BRIEFING_DISMISSED_LEGACY_KEY) === today) {
    removeLocal(BRIEFING_DISMISSED_LEGACY_KEY)
  }
}

export function useDailyBriefing(userId?: string | null) {
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    if (!userId) return
    const today = briefingTodayYmd()
    const dismissedDate = readBriefingDismissedYmd(userId)
    const autoOpenDone = readBriefingAutoOpenDone(userId)
    if (!shouldAutoOpenBriefing(dismissedDate, today, { autoOpenDone })) return
    const t = window.setTimeout(() => setIsVisible(true), 800)
    return () => window.clearTimeout(t)
  }, [userId])

  const rememberToday = useCallback(
    (on: boolean) => {
      if (!userId) return
      if (on) rememberBriefingDismissedToday(userId)
      else forgetBriefingDismissedToday(userId)
    },
    [userId],
  )

  const dismiss = useCallback(
    (dontShowToday = false) => {
      if (userId) {
        // Any close ends auto-open forever; optional checkbox also stamps today.
        markBriefingAutoOpenDone(userId)
        if (dontShowToday) rememberBriefingDismissedToday(userId)
      }
      setIsVisible(false)
    },
    [userId],
  )

  const showBriefing = useCallback(() => setIsVisible(true), [])

  return { isVisible, dismiss, rememberToday, showBriefing }
}

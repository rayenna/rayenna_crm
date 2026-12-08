import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useZenithLayoutMode } from '../../hooks/useZenithNarrowLayout'

const STORAGE_KEY = 'zenith-ask-shortcut-tip-dismissed'

/**
 * One-shot laptop tip for Ask shortcuts `/` and `A` (P2 F12).
 */
export default function ZenithAskShortcutTip({ enabled }: { enabled: boolean }) {
  const { desktop } = useZenithLayoutMode()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!enabled || !desktop) {
      setVisible(false)
      return
    }
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === '1') {
        setVisible(false)
        return
      }
    } catch {
      /* show tip when storage blocked */
    }
    setVisible(true)
  }, [enabled, desktop])

  if (!visible) return null

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1')
    } catch {
      /* ignore */
    }
    setVisible(false)
  }

  return (
    <div className="zenith-ask-shortcut-tip" role="status">
      <p className="zenith-ask-shortcut-tip__text">
        Tip: press <kbd className="zenith-ask-shortcut-tip__kbd">/</kbd> or{' '}
        <kbd className="zenith-ask-shortcut-tip__kbd">A</kbd> anytime to focus Ask Zenith
      </p>
      <button
        type="button"
        className="zenith-ask-shortcut-tip__dismiss"
        onClick={dismiss}
        aria-label="Dismiss shortcut tip"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}

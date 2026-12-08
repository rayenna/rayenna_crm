import { useState } from 'react'
import AskChipWithFav from './AskChipWithFav'
import type { ZenithAskPreferences } from '../../utils/zenithAskPreferencesStorage'

const ASK_WIN_KEY = 'zenith-ask-has-succeeded'

export function markZenithAskSuccess(): void {
  try {
    window.localStorage.setItem(ASK_WIN_KEY, '1')
  } catch {
    /* ignore */
  }
}

function hasZenithAskSucceeded(): boolean {
  try {
    return window.localStorage.getItem(ASK_WIN_KEY) === '1'
  } catch {
    return false
  }
}

type Props = {
  starterQuestions: string[]
  browseQuestions: string[]
  playbookQuestions?: string[]
  preferences: ZenithAskPreferences
  onFavoritesChange: (next: string[]) => void
  onAsk: (q: string) => void
  disabled?: boolean
  /** Dense dock layout */
  dense?: boolean
  filterSummary?: string
}

/**
 * Shared Ask empty state: 3–6 starters first, then progressive “Browse more”.
 */
export default function ZenithAskStarter({
  starterQuestions,
  browseQuestions,
  playbookQuestions = [],
  preferences,
  onFavoritesChange,
  onAsk,
  disabled = false,
  dense = false,
  filterSummary,
}: Props) {
  const [browseOpen, setBrowseOpen] = useState(false)
  const returning = hasZenithAskSucceeded()
  const starters = starterQuestions.filter(Boolean).slice(0, returning ? 3 : 6)
  const browse = browseQuestions.filter((q) => q && !starters.includes(q))
  const playbooks = playbookQuestions.filter((q) => q && !starters.includes(q))

  return (
    <div className={`zenith-ask-starter${dense ? ' zenith-ask-starter--dense' : ''}`}>
      <div className="zenith-ask-starter__head">
        <span className="zenith-ask-starter__label">
          {returning ? 'Ask again' : 'Start here'}
        </span>
        {filterSummary ? (
          <p className="zenith-ask-starter__sub">
            Answers use your Zenith filters ({filterSummary})
          </p>
        ) : (
          <p className="zenith-ask-starter__sub">
            {returning
              ? 'Pick a prompt, or type your own question'
              : 'Pick a prompt, or type your own question'}
          </p>
        )}
      </div>
      <div className="zenith-ask-examples zenith-ask-examples--panel zenith-ask-starter__chips">
        {starters.map((q) => (
          <AskChipWithFav
            key={q}
            question={q}
            disabled={disabled}
            preferences={preferences}
            onFavoritesChange={onFavoritesChange}
            onAsk={() => onAsk(q)}
          />
        ))}
      </div>

      {playbooks.length > 0 || browse.length > 0 ? (
        <div className="zenith-ask-starter__browse">
          <button
            type="button"
            className="zenith-ask-starter__browse-toggle"
            aria-expanded={browseOpen}
            disabled={disabled}
            onClick={() => setBrowseOpen((v) => !v)}
          >
            {browseOpen ? 'Hide more prompts' : 'Browse more prompts'}
          </button>
          {browseOpen ? (
            <div className="zenith-ask-starter__browse-body">
              {playbooks.length > 0 ? (
                <div className="zenith-ask-playbooks" aria-label="Guided playbooks">
                  <span className="zenith-ask-playbooks__label">Playbooks</span>
                  <div className="zenith-ask-examples zenith-ask-examples--panel">
                    {playbooks.map((q) => (
                      <AskChipWithFav
                        key={q}
                        question={q}
                        disabled={disabled}
                        preferences={preferences}
                        onFavoritesChange={onFavoritesChange}
                        onAsk={() => onAsk(q)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              {browse.length > 0 ? (
                <div aria-label="More example questions">
                  <span className="zenith-ask-examples__label">More questions</span>
                  <div className="zenith-ask-examples zenith-ask-examples--panel">
                    {browse.map((q) => (
                      <AskChipWithFav
                        key={q}
                        question={q}
                        disabled={disabled}
                        preferences={preferences}
                        onFavoritesChange={onFavoritesChange}
                        onAsk={() => onAsk(q)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Prefer favorites, then role examples — first N unique prompts. */
export function buildZenithAskStarterList(
  favorites: string[] | undefined,
  examples: string[],
  limit = 4,
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const q of [...(favorites ?? []), ...examples]) {
    const t = q.trim()
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
    if (out.length >= limit) break
  }
  return out
}

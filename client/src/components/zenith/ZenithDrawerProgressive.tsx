import { useZenithLayoutMode } from '../../hooks/useZenithNarrowLayout'
import type { ReactNode } from 'react'

type Section = {
  id: string
  title: string
  defaultOpen?: boolean
  children: ReactNode
}

type Props = {
  /** When true (or on phone), wrap children in Summary / Act / History disclosures. */
  sections: Section[]
  /** Force progressive even on desktop (tests). */
  force?: boolean
}

/**
 * Phone drawers: progressive Summary → Act → History (P2).
 * Desktop/tablet: render sections as plain stacked blocks (no extra chrome).
 */
export default function ZenithDrawerProgressive({ sections, force = false }: Props) {
  const { phone } = useZenithLayoutMode()
  const progressive = force || phone

  if (!progressive) {
    return (
      <div className="zenith-drawer-progressive zenith-drawer-progressive--flat space-y-0">
        {sections.map((s) => (
          <div key={s.id} data-drawer-section={s.id}>
            {s.children}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="zenith-drawer-progressive space-y-2">
      {sections.map((s) => (
        <details
          key={s.id}
          className="zenith-drawer-details"
          data-drawer-section={s.id}
          open={s.defaultOpen ?? false}
        >
          <summary className="zenith-drawer-details__summary">{s.title}</summary>
          <div className="zenith-drawer-details__body">{s.children}</div>
        </details>
      ))}
    </div>
  )
}

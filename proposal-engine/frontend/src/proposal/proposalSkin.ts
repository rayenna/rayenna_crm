/** Dual proposal presentation skins — Classic (default) vs Professional (brochure). */

export type ProposalSkin = 'classic' | 'professional';

export const PROPOSAL_SKIN_STORAGE_KEY = 'pe.proposalSkin';

/**
 * Embedded on `proposalView` JSON so skin syncs with the existing CRM proposal
 * snapshot (no DB column). Stripped when parsing the view model for the document.
 */
export const PE_PROPOSAL_SKIN_VIEW_KEY = 'peProposalSkin';

export function isProposalSkin(v: unknown): v is ProposalSkin {
  return v === 'classic' || v === 'professional';
}

export function readStoredProposalSkin(): ProposalSkin {
  try {
    const raw = sessionStorage.getItem(PROPOSAL_SKIN_STORAGE_KEY);
    if (isProposalSkin(raw)) return raw;
  } catch {
    /* ignore */
  }
  return 'classic';
}

export function writeStoredProposalSkin(skin: ProposalSkin): void {
  try {
    sessionStorage.setItem(PROPOSAL_SKIN_STORAGE_KEY, skin);
  } catch {
    /* ignore */
  }
}

/** Attach skin to a proposalView snapshot for cross-device sync. */
export function attachSkinToProposalView(
  view: unknown,
  skin: ProposalSkin,
): Record<string, unknown> {
  const base =
    view && typeof view === 'object' && !Array.isArray(view)
      ? { ...(view as Record<string, unknown>) }
      : {};
  base[PE_PROPOSAL_SKIN_VIEW_KEY] = skin;
  return base;
}

/** Read skin from a stored proposalView (or artifact field). Default Classic. */
export function readSkinFromProposalView(raw: unknown): ProposalSkin | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = (raw as Record<string, unknown>)[PE_PROPOSAL_SKIN_VIEW_KEY];
  return isProposalSkin(v) ? v : null;
}

/**
 * Resolve skin for a project: saved artifact → proposalView meta → Classic.
 * Classic is always the product default. Session storage is UX-only and must
 * not override the default when a project has no saved skin.
 */
export function resolveProposalSkin(opts: {
  artifactSkin?: unknown;
  proposalView?: unknown;
  /** @deprecated Ignored — kept for call-site compatibility. */
  sessionSkin?: ProposalSkin;
}): ProposalSkin {
  if (isProposalSkin(opts.artifactSkin)) return opts.artifactSkin;
  const fromView = readSkinFromProposalView(opts.proposalView);
  if (fromView) return fromView;
  return 'classic';
}

/** Brand tokens for Professional skin (logo navy + gold). */
export const PRO_NAVY = '#0A1445';
export const PRO_NAVY_DEEP = '#070e2e';
export const PRO_GOLD = '#FDB813';
export const PRO_GOLD_SOFT = '#F5A623';

/** Hex without `#` for DOCX / PPTX APIs. */
export const PRO_NAVY_HEX = '0A1445';
export const PRO_GOLD_HEX = 'FDB813';
export const CLASSIC_NAVY_HEX = '0d1b3a';
export const CLASSIC_GOLD_HEX = 'eab308';

/** Brand palette for Word/PowerPoint exports by active proposal skin. */
export function exportBrandColors(skin: ProposalSkin = 'classic'): {
  navy: string;
  gold: string;
  headingBorder: string;
  mutedOnNavy: string;
  linkOnNavy: string;
} {
  if (skin === 'professional') {
    return {
      navy: PRO_NAVY_HEX,
      gold: PRO_GOLD_HEX,
      headingBorder: PRO_GOLD_HEX,
      mutedOnNavy: 'E8EDF7',
      linkOnNavy: 'FDB813',
    };
  }
  return {
    navy: CLASSIC_NAVY_HEX,
    gold: CLASSIC_GOLD_HEX,
    headingBorder: 'C7D2FE',
    mutedOnNavy: 'C7D2FE',
    linkOnNavy: '93C5FD',
  };
}

export const BRAND_KIT = {
  logoOfficial: '/brand-kit/rayenna_logo_official.jpg',
  /** Clean portrait crop for Professional cover art column (no brochure overlays). */
  coverPhoto: '/brand-kit/cover-photo.jpg',
  /** Portrait brand art for About (installer + panels) — flow caption bar, not absolute overlay. */
  aboutPhoto: '/brand-kit/about-photo.jpg',
  /** Landscape rooftop for Process — paired with navy band below image. */
  processPhoto: '/brand-kit/process-photo.jpg',
  /** Legacy brochure extracts kept for any residual references. */
  heroCover: '/brand-kit/corp-hero.jpg',
  aboutSide: '/brand-kit/about-side.jpg',
  processBanner: '/brand-kit/corp-secondary.jpg',
  closingWide: '/brand-kit/closing-wide.jpg',
} as const;

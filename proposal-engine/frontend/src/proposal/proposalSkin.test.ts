import { describe, expect, it } from 'vitest';
import {
  attachSkinToProposalView,
  exportBrandColors,
  CLASSIC_GOLD_HEX,
  CLASSIC_NAVY_HEX,
  PE_PROPOSAL_SKIN_VIEW_KEY,
  PRO_GOLD_HEX,
  PRO_NAVY_HEX,
  readSkinFromProposalView,
  resolveProposalSkin,
} from './proposalSkin';

describe('exportBrandColors', () => {
  it('returns Classic navy/gold by default', () => {
    const c = exportBrandColors();
    expect(c.navy).toBe(CLASSIC_NAVY_HEX);
    expect(c.gold).toBe(CLASSIC_GOLD_HEX);
    expect(c.headingBorder).toBe('C7D2FE');
  });

  it('returns Professional brochure navy/gold', () => {
    const c = exportBrandColors('professional');
    expect(c.navy).toBe(PRO_NAVY_HEX);
    expect(c.gold).toBe(PRO_GOLD_HEX);
    expect(c.headingBorder).toBe(PRO_GOLD_HEX);
  });
});

describe('proposal skin persistence helpers', () => {
  it('embeds and reads skin from proposalView without losing document fields', () => {
    const view = attachSkinToProposalView(
      { refNumber: 'REY/1', generatedAt: '2026-01-01', systemSizeKw: 3 },
      'professional',
    );
    expect(view[PE_PROPOSAL_SKIN_VIEW_KEY]).toBe('professional');
    expect(view.refNumber).toBe('REY/1');
    expect(readSkinFromProposalView(view)).toBe('professional');
  });

  it('resolveProposalSkin prefers artifact, then view, else Classic (ignores session)', () => {
    expect(
      resolveProposalSkin({
        artifactSkin: 'professional',
        proposalView: attachSkinToProposalView({}, 'classic'),
      }),
    ).toBe('professional');
    expect(
      resolveProposalSkin({
        proposalView: attachSkinToProposalView({ refNumber: 'x' }, 'professional'),
        sessionSkin: 'classic',
      }),
    ).toBe('professional');
    // Session alone must not flip the default away from Classic.
    expect(resolveProposalSkin({ sessionSkin: 'professional' })).toBe('classic');
    expect(resolveProposalSkin({})).toBe('classic');
  });
});

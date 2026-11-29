import { describe, expect, it } from 'vitest';
import { ABOUT_P1, normalizeAboutP1 } from './proposalCopy';

describe('normalizeAboutP1', () => {
  it('keeps the Rayenna subject on stock copy', () => {
    expect(ABOUT_P1.startsWith('Rayenna is a leading')).toBe(true);
    expect(normalizeAboutP1(ABOUT_P1)).toBe(ABOUT_P1);
  });

  it('repairs truncated copy missing the subject', () => {
    expect(
      normalizeAboutP1(
        'is a leading solar energy solutions provider based in Kochi, Kerala.',
      ),
    ).toBe('Rayenna is a leading solar energy solutions provider based in Kochi, Kerala.');
  });

  it('shortens full legal name to Rayenna', () => {
    expect(
      normalizeAboutP1(
        'Rayenna Energy Private Limited is a leading solar energy solutions provider based in Kochi, Kerala.',
      ),
    ).toBe('Rayenna is a leading solar energy solutions provider based in Kochi, Kerala.');
  });
});

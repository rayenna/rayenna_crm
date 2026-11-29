/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest';
import {
  COVER_HERO_OVERLAY_OPACITY,
  COVER_HERO_SRC,
  applyCompositedCoverToClone,
  stripEmptyPrintWrappers,
} from './coverHero';

describe('coverHero', () => {
  it('uses a strong enough wash for bright hero regions (WhatsApp-safe bake)', () => {
    expect(COVER_HERO_SRC).toBe('/proposal_cover_hero.jpg');
    expect(COVER_HERO_OVERLAY_OPACITY).toBeGreaterThanOrEqual(0.65);
  });

  it('does not replace Professional brand-kit cover hero on PDF/Share clone', async () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <div data-pdf-section="cover" data-proposal-skin="professional">
        <div class="pro-cover-row">
          <div class="pro-cover-copy">Copy</div>
          <div class="pro-cover-art">
            <img data-docx-image="cover-hero" data-pro-photo="cover" src="/brand-kit/cover-photo.jpg" alt="" />
          </div>
        </div>
        <div data-pdf-cover-wash></div>
      </div>
    `;
    await applyCompositedCoverToClone(root);
    const hero = root.querySelector<HTMLImageElement>('img[data-docx-image="cover-hero"]');
    expect(hero?.getAttribute('src')).toBe('/brand-kit/cover-photo.jpg');
    expect(root.querySelector('[data-pdf-cover-wash]')).toBeNull();
  });

  it('stripEmptyPrintWrappers removes leaf-empty divs without section markers', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <div data-pdf-section="cover"><img alt="" /></div>
      <div></div>
      <div><span> </span></div>
      <div data-pdf-keep="divider"><div></div></div>
    `;
    stripEmptyPrintWrappers(root);
    expect(root.querySelector('[data-pdf-section="cover"]')).toBeTruthy();
    expect(root.querySelector('[data-pdf-keep="divider"]')).toBeTruthy();
    // Empty anonymous wrappers removed
    const plainDivs = Array.from(root.children).filter(
      (el) =>
        el instanceof HTMLElement &&
        !el.hasAttribute('data-pdf-section') &&
        !el.hasAttribute('data-pdf-keep'),
    );
    expect(plainDivs.every((el) => (el.textContent ?? '').trim().length > 0 || el.children.length > 0)).toBe(
      true,
    );
  });
});

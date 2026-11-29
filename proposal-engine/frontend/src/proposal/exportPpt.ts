import type PptxGenJS from 'pptxgenjs';
import type { ProposalCustomSectionBeforeBoq } from '../lib/customerStore';
import { formatEmailForDisplay } from '../lib/customerStore';
import type { AiRoofLayoutResponse } from '../lib/apiClient';
import { CATEGORIES } from '../lib/costingConstants';
import { fmtINR, fmtINRFull } from './format';
import {
  ABOUT_HIGHLIGHTS,
  closingNoteModel,
  closingText,
  isCollapsedClosingNote,
  DELIVERY_TERMS,
  OUR_PROCESS_STEPS,
  OUR_SERVICES,
  scopeText,
  SERVICE_DETAILS,
  SUBSIDY_DISCLAIMER_TEXT,
  TERMS_AND_CONDITIONS,
  WHAT_WE_OFFER_INTRO,
} from './proposalCopy';
import {
  buildCommercialsWaterfall,
  resolveTechDetailCards,
  buildWarrantyRows,
  commercialsFromProposal,
  resolveAuthorityFees,
  resolveExclusions,
  resolveKeyPoints,
  resolveOfferValidity,
  resolvePaymentMilestones,
  resolveRaciRows,
  subsidyCreditNote,
  techDetailsFootnote,
} from './proposalContent';
import { renderCumulativeSavingsChartPng } from './cumulativeSavingsChart';
import { proposalDisplayCapacityKw } from './proposalAssembly';
import {
  proposalForHeading,
  rewriteSystemTypeInOverrides,
  systemTypeArticle,
  systemTypeDiagramSrc,
  systemTypeHeadingTerm,
} from './systemTypeLabel';
import { isOptionalSectionIncluded, type IncludedOptionalSections } from './optionalSections';
import {
  normalizeSectionOrder,
  REORDERABLE_SECTIONS,
  type ReorderableSectionId,
  type SectionOrder,
} from './sectionOrder';
import { ov, resolveScopeSectionsForExport } from './textOverridesApply';
import type { ProposalData, TextOverrides } from './types';
import { loadCoverHeroComposited } from './coverHero';
import {
  BRAND_KIT,
  exportBrandColors,
  type ProposalSkin,
} from './proposalSkin';

export { commercialsFromProposal };

const WHITE = 'FFFFFF';
const SLATE = '334155';
const MUTED = '64748b';
const LIGHT = 'F8FAFC';
const CARD = 'EEF2FF';
const FONT = 'Calibri';

/** Classic defaults — overridden per-export when skin is Professional. */
let NAVY = '0d1b3a';
let GOLD = 'eab308';

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

const PPT_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i;

/** Validate a data-URI so pptxgenjs can embed it; returns null if unusable. */
export function normalizePptImageDataUri(src: string): string | null {
  const t = src.trim().replace(/\s+/g, '');
  if (!PPT_DATA_IMAGE_RE.test(t)) return null;
  const comma = t.indexOf(',');
  if (comma < 0 || t.length - comma < 8) return null;
  return t;
}

/**
 * Pull embeddable images from custom-section HTML (base64 data URIs stored in Neon).
 * Primary path for panel-layout / inserted editor images.
 */
export function extractCustomSectionImages(html: string): string[] {
  if (!html) return [];
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string | null | undefined) => {
    if (!raw) return;
    const normalized = normalizePptImageDataUri(raw);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    out.push(normalized);
  };

  if (typeof document !== 'undefined') {
    const host = document.createElement('div');
    host.innerHTML = html;
    host.querySelectorAll('img[src]').forEach((el) => {
      push(el.getAttribute('src'));
    });
  }

  // Regex fallback (and catch attrs the DOM walk missed).
  const re = /<img\b[^>]*\bsrc\s*=\s*["'](data:image\/[^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    push(m[1]);
  }

  return out;
}

/** Keep image-only custom sections (plain-text filter would drop them). */
export function customSectionHasExportableContent(sec: ProposalCustomSectionBeforeBoq): boolean {
  if (sec.title.trim()) return true;
  if (htmlToPlainText(sec.bodyHtml || '')) return true;
  if (/<img\b/i.test(sec.bodyHtml || '')) return true;
  if (extractCustomSectionImages(sec.bodyHtml || '').length > 0) return true;
  if (sec.mediaPosterUrl && normalizePptImageDataUri(sec.mediaPosterUrl)) return true;
  return false;
}

export function proposalDownloadStem(p: ProposalData): string {
  const name = (p.customer.customerName || 'Customer').replace(/\s+/g, '_').replace(/[^\w.-]/g, '');
  const ref = p.refNumber.replace(/\//g, '-');
  return `Rayenna_Proposal_${name}_${ref}`;
}

function arrayBufferToDataUrl(buf: ArrayBuffer, mime = 'image/jpeg'): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function imageElToBuffer(img: HTMLImageElement): Promise<ArrayBuffer | undefined> {
  if (!img.complete || img.naturalWidth === 0) {
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }
  if (!img.naturalWidth) return undefined;
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(undefined);
      return;
    }
    ctx.drawImage(img, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(undefined);
          return;
        }
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result as ArrayBuffer);
        fr.onerror = () => resolve(undefined);
        fr.readAsArrayBuffer(blob);
      },
      'image/jpeg',
      0.9,
    );
  });
}

async function loadImages(
  container?: HTMLElement | null,
  systemType?: string | null,
  skin: ProposalSkin = 'classic',
): Promise<{
  logo?: string;
  diagram?: string;
  roof?: string;
  coverHero?: string;
  closingSolar?: string;
}> {
  let logoBuf: ArrayBuffer | undefined;
  let diagramBuf: ArrayBuffer | undefined;
  let roofBuf: ArrayBuffer | undefined;
  let closingBuf: ArrayBuffer | undefined;
  let coverBuf: ArrayBuffer | undefined;
  if (container) {
    const logoImg =
      container.querySelector<HTMLImageElement>('[data-docx-image="logo"]') ??
      container.querySelector<HTMLImageElement>('img[src*="rayenna_logo"]');
    const diagramImg =
      container.querySelector<HTMLImageElement>('[data-docx-image="diagram"]') ??
      container.querySelector<HTMLImageElement>('img[src*="solar_setup_colorful"]') ??
      container.querySelector<HTMLImageElement>('img[src*="rayenna_proposal"]');
    const roofImg = container.querySelector<HTMLImageElement>('[data-docx-image="roof-layout"]');
    const closingImg =
      container.querySelector<HTMLImageElement>('[data-docx-image="closing-solar"]') ??
      container.querySelector<HTMLImageElement>('img[src*="closing_note_solar"]');
    const coverImg =
      container.querySelector<HTMLImageElement>('img[data-docx-image="cover-hero"]') ??
      container.querySelector<HTMLImageElement>('img[data-pro-photo="cover"]');
    try {
      if (logoImg) logoBuf = await imageElToBuffer(logoImg);
      if (diagramImg) diagramBuf = await imageElToBuffer(diagramImg);
      if (roofImg) roofBuf = await imageElToBuffer(roofImg);
      if (closingImg) closingBuf = await imageElToBuffer(closingImg);
      if (skin === 'professional' && coverImg) coverBuf = await imageElToBuffer(coverImg);
    } catch {
      /* best-effort */
    }
  }
  if (!logoBuf || !diagramBuf || !closingBuf) {
    try {
      const [logoResp, diagResp, closingResp] = await Promise.all([
        fetch('/rayenna_logo.jpg'),
        fetch(systemTypeDiagramSrc(systemType)),
        fetch('/closing_note_solar.jpg'),
      ]);
      if (!logoBuf && logoResp.ok) logoBuf = await logoResp.arrayBuffer();
      if (!diagramBuf && diagResp.ok) diagramBuf = await diagResp.arrayBuffer();
      if (!closingBuf && closingResp.ok) closingBuf = await closingResp.arrayBuffer();
    } catch {
      /* optional */
    }
  }
  let coverHero: string | undefined;
  if (skin === 'professional') {
    if (!coverBuf) {
      try {
        const resp = await fetch(BRAND_KIT.coverPhoto);
        if (resp.ok) coverBuf = await resp.arrayBuffer();
      } catch {
        /* optional */
      }
    }
    coverHero = coverBuf ? arrayBufferToDataUrl(coverBuf) : undefined;
  } else {
    const coverComposited = await loadCoverHeroComposited();
    coverHero = coverComposited?.dataUrl;
  }
  return {
    logo: logoBuf ? arrayBufferToDataUrl(logoBuf) : undefined,
    diagram: diagramBuf ? arrayBufferToDataUrl(diagramBuf) : undefined,
    roof: roofBuf ? arrayBufferToDataUrl(roofBuf) : undefined,
    coverHero,
    closingSolar: closingBuf ? arrayBufferToDataUrl(closingBuf) : undefined,
  };
}

function addFooterMeta(slide: PptxGenJS.Slide, p: ProposalData) {
  slide.addText('Rayenna Energy Private Limited  ·  Confidential', {
    x: 0.45,
    y: 7.24,
    w: 8.4,
    h: 0.22,
    fontFace: FONT,
    fontSize: 10,
    color: WHITE,
  });
  slide.addText(p.refNumber, {
    x: 9.0,
    y: 7.24,
    w: 3.85,
    h: 0.22,
    fontFace: FONT,
    fontSize: 10,
    color: GOLD,
    align: 'right',
  });
}

function addSectionTitle(slide: PptxGenJS.Slide, title: string, eyebrow?: string) {
  if (eyebrow) {
    slide.addText(eyebrow.toUpperCase(), {
      x: 0.5,
      y: 0.28,
      w: 12.3,
      h: 0.22,
      fontFace: FONT,
      fontSize: 10,
      color: GOLD,
      bold: true,
      charSpacing: 2,
    });
  }
  slide.addText(title, {
    x: 0.5,
    y: eyebrow ? 0.48 : 0.28,
    w: 12.3,
    h: 0.4,
    fontFace: FONT,
    fontSize: 22,
    color: NAVY,
    bold: true,
  });
  slide.addShape('rect', {
    x: 0.5,
    y: eyebrow ? 0.92 : 0.72,
    w: 1.6,
    h: 0.05,
    fill: { color: GOLD },
    line: { color: GOLD },
  });
}

function contentTop(hasEyebrow: boolean) {
  return hasEyebrow ? 1.12 : 0.92;
}

/**
 * Body section ids to emit in PPT, honouring saved order + optional includes.
 * Exported for regression tests (Save → export must match preview).
 */
export function pptOrderedBodySectionIds(
  sectionOrder?: SectionOrder | string[] | null,
  includedOptionalSections?: IncludedOptionalSections | null,
  flags?: {
    hasBom?: boolean;
    includeRoof?: boolean;
    hasCustomSections?: boolean;
  },
): ReorderableSectionId[] {
  const opt = (id: Parameters<typeof isOptionalSectionIncluded>[0]) =>
    isOptionalSectionIncluded(id, includedOptionalSections);
  return normalizeSectionOrder(sectionOrder).filter((id) => {
    if (flags) {
      if (id === 'bom' && flags.hasBom === false) return false;
      if (id === 'roof-layout' && flags.includeRoof !== true) return false;
      if (id === 'custom-sections' && flags.hasCustomSections === false) return false;
    }
    const meta = REORDERABLE_SECTIONS.find((s) => s.id === id);
    if (meta?.optionalId) {
      return opt(meta.optionalId as Parameters<typeof isOptionalSectionIncluded>[0]);
    }
    return true;
  });
}

export async function exportToPpt(
  p: ProposalData,
  options?: {
    bomComments?: Record<string, string>;
    textOverrides?: TextOverrides;
    container?: HTMLElement | null;
    roofLayout?: AiRoofLayoutResponse | null;
    customSectionsBeforeBoq?: ProposalCustomSectionBeforeBoq[];
    includedOptionalSections?: IncludedOptionalSections | null;
    sectionOrder?: SectionOrder | string[] | null;
    skin?: ProposalSkin;
  },
): Promise<void> {
  const skin = options?.skin ?? 'classic';
  const brand = exportBrandColors(skin);
  NAVY = brand.navy;
  GOLD = brand.gold;

  const overrides = options?.textOverrides
    ? rewriteSystemTypeInOverrides(options.textOverrides, p.systemType)
    : options?.textOverrides;
  const opt = (id: Parameters<typeof isOptionalSectionIncluded>[0]) =>
    isOptionalSectionIncluded(id, options?.includedOptionalSections);
  const images = await loadImages(options?.container, p.systemType, skin);
  const capacityKw = proposalDisplayCapacityKw(p);
  const heading = proposalForHeading(capacityKw, p.systemType);
  const dateStr = new Date(p.generatedAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = `Proposal — ${p.customer.customerName || 'Rayenna Energy'}`;
  pptx.author = 'Rayenna Energy Private Limited';
  pptx.company = 'Rayenna Energy Private Limited';
  pptx.subject = heading;
  pptx.defineSlideMaster({
    title: 'RAYENNA',
    background: { color: WHITE },
    objects: [
      { rect: { x: 0, y: 0, w: '100%', h: 0.08, fill: { color: GOLD } } },
      { rect: { x: 0, y: 7.22, w: '100%', h: 0.28, fill: { color: NAVY } } },
    ],
  });

  const newSlide = () => {
    const slide = pptx.addSlide({ masterName: 'RAYENNA' });
    addFooterMeta(slide, p);
    return slide;
  };

  // ── 1. Cover ────────────────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    const proCover = skin === 'professional';
    // Classic: composited navy-wash wallpaper. Professional: navy panel + side photo.
    if (proCover) {
      s.background = { color: NAVY };
      // Framed side photo fills the art column height (aligned with copy band).
      s.addShape('roundRect', {
        x: 8.2,
        y: 0.55,
        w: 4.85,
        h: 6.4,
        fill: { color: '070e2e' },
        line: { color: GOLD, width: 1.25 },
      });
      if (images.coverHero) {
        s.addImage({ data: images.coverHero, x: 8.35, y: 0.7, w: 4.55, h: 6.1 });
      }
      s.addShape('rect', {
        x: 8.2,
        y: 0.55,
        w: 4.85,
        h: 0.08,
        fill: { color: GOLD },
        line: { color: GOLD },
      });
    } else if (images.coverHero) {
      s.background = { data: images.coverHero };
      s.addShape('rect', {
        x: 12.55,
        y: 0,
        w: 0.78,
        h: 7.5,
        fill: { color: GOLD },
        line: { color: GOLD },
      });
    } else {
      s.background = { color: NAVY };
      s.addShape('rect', {
        x: 12.55,
        y: 0,
        w: 0.78,
        h: 7.5,
        fill: { color: GOLD },
        line: { color: GOLD },
      });
    }
    const copyW = proCover ? 7.2 : 9.8;
    const titleW = proCover ? 6.8 : 9.2;
    if (images.logo) {
      s.addShape('roundRect', {
        x: 0.55,
        y: 0.4,
        w: 1.55,
        h: 1.15,
        fill: { color: WHITE },
        rectRadius: 0.08,
      });
      s.addImage({ data: images.logo, x: 0.68, y: 0.5, w: 1.3, h: 0.95 });
    }
    s.addText('RAYENNA ENERGY PRIVATE LIMITED', {
      x: 2.3,
      y: 0.55,
      w: copyW,
      h: 0.38,
      fontFace: FONT,
      fontSize: 16,
      color: WHITE,
      bold: true,
    });
    s.addText('Door No. 3329/52, Ray Bhavan, NH Bypass, Thykoodam, Kochi – 682019', {
      x: 2.3,
      y: 0.92,
      w: copyW,
      h: 0.22,
      fontFace: FONT,
      fontSize: 11,
      color: 'CBD5E1',
    });
    s.addText('sales@rayenna.energy  ·  www.rayennaenergy.com', {
      x: 2.3,
      y: 1.14,
      w: copyW,
      h: 0.18,
      fontFace: FONT,
      fontSize: 10,
      color: '94A3B8',
    });
    // Phone on its own line — matches preview/PDF cover; avoids mid-number wrap.
    s.addText('+91 7907 369 304', {
      x: 2.3,
      y: 1.32,
      w: copyW,
      h: 0.18,
      fontFace: FONT,
      fontSize: 10,
      color: '94A3B8',
    });

    s.addText('PROPOSAL FOR', {
      x: 0.55,
      y: 2.35,
      w: copyW + 0.4,
      h: 0.28,
      fontFace: FONT,
      fontSize: 12,
      color: GOLD,
      bold: true,
      charSpacing: 3,
    });
    s.addText(heading, {
      x: 0.55,
      y: 2.68,
      w: titleW,
      h: 0.7,
      fontFace: FONT,
      fontSize: 26,
      color: WHITE,
      bold: true,
    });
    const coverKw = proposalDisplayCapacityKw(p);
    if (coverKw > 0) {
      const badgeX = proCover ? 6.15 : 10.55;
      s.addShape('ellipse', {
        x: badgeX,
        y: 2.35,
        w: 1.85,
        h: 1.85,
        fill: { color: GOLD },
        line: { color: GOLD },
      });
      s.addText(Number.isInteger(coverKw) ? String(coverKw) : coverKw.toFixed(1), {
        x: badgeX,
        y: 2.75,
        w: 1.85,
        h: 0.7,
        fontFace: FONT,
        fontSize: 28,
        color: NAVY,
        bold: true,
        align: 'center',
      });
      s.addText('kW', {
        x: badgeX,
        y: 3.4,
        w: 1.85,
        h: 0.3,
        fontFace: FONT,
        fontSize: 12,
        color: NAVY,
        bold: true,
        align: 'center',
      });
    }
    if (p.customer.location) {
      s.addText(p.customer.location, {
        x: 0.55,
        y: 3.45,
        w: titleW,
        h: 0.28,
        fontFace: FONT,
        fontSize: 14,
        color: 'E2E8F0',
      });
    }

    const meta: string[] = [];
    if (p.customer.customerName) meta.push(`To  ${p.customer.customerName}`);
    if (p.customer.contactPerson) meta.push(`Attn  ${p.customer.contactPerson}`);
    if (p.customer.phone) meta.push(p.customer.phone);
    const email = formatEmailForDisplay(p.customer.email);
    if (email) meta.push(email);
    s.addText(meta.join('   ·   '), {
      x: 0.55,
      y: 4.25,
      w: copyW + 0.4,
      h: 0.4,
      fontFace: FONT,
      fontSize: 13,
      color: WHITE,
    });
    if (p.projectNumber != null || p.customerNumber) {
      s.addText(
        [
          p.projectNumber != null ? `Project #${p.projectNumber}` : '',
          p.customerNumber ? `Customer #${p.customerNumber}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        {
          x: 0.55,
          y: 4.7,
          w: copyW + 0.4,
          h: 0.28,
          fontFace: FONT,
          fontSize: 12,
          color: '94A3B8',
        },
      );
    }

    s.addText(`Ref  ${p.refNumber}`, {
      x: 0.55,
      y: 6.55,
      w: proCover ? 4.5 : 7,
      h: 0.28,
      fontFace: FONT,
      fontSize: 12,
      color: GOLD,
    });
    s.addText(dateStr, {
      x: proCover ? 5.2 : 7.6,
      y: 6.55,
      w: proCover ? 2.6 : 4.5,
      h: 0.28,
      fontFace: FONT,
      fontSize: 12,
      color: WHITE,
      align: 'right',
    });
  }

  // ── 2. Executive summary ────────────────────────────────────────────────
  {
    const s = newSlide();
    addSectionTitle(s, 'Executive Summary', 'Overview');
    const y0 = contentTop(true);
    const name = p.customer.customerName || 'Valued Customer';
    s.addShape('roundRect', {
      x: 0.5,
      y: y0,
      w: 12.3,
      h: 0.85,
      fill: { color: NAVY },
      rectRadius: 0.08,
    });
    s.addText('Prepared exclusively for', {
      x: 0.7,
      y: y0 + 0.1,
      w: 11.9,
      h: 0.22,
      fontFace: FONT,
      fontSize: 10,
      color: GOLD,
    });
    s.addText(name, {
      x: 0.7,
      y: y0 + 0.32,
      w: 11.9,
      h: 0.4,
      fontFace: FONT,
      fontSize: 18,
      color: WHITE,
      bold: true,
    });

    const typeTerm = systemTypeHeadingTerm(p.systemType);
    const plantPhrase =
      capacityKw > 0
        ? `a ${capacityKw} kW ${typeTerm}`
        : `${systemTypeArticle(p.systemType)} ${typeTerm}`;
    const p1 = ov(
      overrides,
      'exec-summary-p1',
      `Rayenna Energy Private Limited is pleased to present this techno-commercial proposal for the design, supply, installation, and commissioning of ${plantPhrase} Solar Photovoltaic Power Plant at your premises${p.customer.location ? ` in ${p.customer.location}` : ''}.`,
    );
    const p2 = ov(
      overrides,
      'exec-summary-p2',
      'This proposal has been prepared based on a detailed assessment of your energy requirements and site conditions. The proposed solar system will significantly reduce your electricity costs, provide energy independence, and contribute to a cleaner environment.',
    );
    s.addText(p1, {
      x: 0.5,
      y: y0 + 1.05,
      w: 12.3,
      h: 1.15,
      fontFace: FONT,
      fontSize: 14,
      color: SLATE,
      valign: 'top',
    });
    s.addText(p2, {
      x: 0.5,
      y: y0 + 2.2,
      w: 12.3,
      h: 0.9,
      fontFace: FONT,
      fontSize: 13,
      color: MUTED,
      valign: 'top',
    });

    const cost = p.roiAutofill?.grandTotal ?? p.roi?.inputs.projectCost ?? 0;
    const cards = [
      capacityKw > 0 ? { label: 'System Capacity', value: `${capacityKw} kW` } : null,
      cost > 0 ? { label: 'Project Investment', value: fmtINR(cost) } : null,
      p.roi ? { label: 'Payback Period', value: `${p.roi.paybackYears.toFixed(1)} yrs` } : null,
      p.roi ? { label: '25-Year Savings', value: fmtINR(p.roi.totalSavings25Years) } : null,
    ].filter((c): c is { label: string; value: string } => !!c);
    cards.forEach((c, i) => {
      const x = 0.5 + i * 3.15;
      s.addShape('roundRect', {
        x,
        y: 5.85,
        w: 3.0,
        h: 1.1,
        fill: { color: CARD },
        rectRadius: 0.08,
      });
      s.addText(c.label.toUpperCase(), {
        x: x + 0.15,
        y: 5.95,
        w: 2.7,
        h: 0.28,
        fontFace: FONT,
        fontSize: 10,
        color: MUTED,
        bold: true,
      });
      s.addText(c.value, {
        x: x + 0.15,
        y: 6.28,
        w: 2.7,
        h: 0.5,
        fontFace: FONT,
        fontSize: 18,
        color: NAVY,
        bold: true,
      });
    });
  }

  const sectionBuilders: Partial<Record<string, () => void>> = {};

  // ── 3. About ────────────────────────────────────────────────────────────
  sectionBuilders['about-rayenna'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'About Rayenna Energy', 'Who we are');
    const about =
      ov(
        overrides,
        'about-p1',
        'Rayenna Energy Private Limited is a leading solar energy solutions provider based in Kochi, Kerala. We specialise in the design, supply, installation, and commissioning of On-Grid, Off-Grid, and Hybrid Solar Power Plants for residential, commercial, and industrial clients across India.',
      ) +
      '\n\n' +
      ov(
        overrides,
        'about-p2',
        'Our team of experienced engineers and technicians ensures that every installation meets the highest standards of quality, safety, and performance.',
      );
    s.addText(about, {
      x: 0.5,
      y: contentTop(true),
      w: 12.3,
      h: 1.5,
      fontFace: FONT,
      fontSize: 14,
      color: SLATE,
    });
    ABOUT_HIGHLIGHTS.forEach((h, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 0.5 + col * 6.2;
      const y = 2.85 + row * 1.25;
      s.addShape('roundRect', {
        x,
        y,
        w: 5.95,
        h: 1.1,
        fill: { color: i % 2 === 0 ? LIGHT : CARD },
        rectRadius: 0.08,
      });
      s.addText(ov(overrides, `about-highlight-${i}`, h.text), {
        x: x + 0.25,
        y: y + 0.22,
        w: 5.45,
        h: 0.66,
        fontFace: FONT,
        fontSize: 13,
        color: NAVY,
        valign: 'middle',
      });
    });
  };

  // ── 4. What we offer ────────────────────────────────────────────────────
  sectionBuilders['what-we-offer'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'What We Offer', 'Solutions');
    // Same shared intro for On-Grid / Hybrid / Off-Grid — only the diagram image changes.
    const intro = ov(overrides, 'what-we-offer-intro', WHAT_WE_OFFER_INTRO);
    s.addText(intro, {
      x: 0.5,
      y: contentTop(true),
      w: images.diagram ? 7.4 : 12.3,
      h: 1.5,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
    });
    if (images.diagram) {
      // Match ~2720×1920 diagram aspect (On-Grid / Hybrid / Off-Grid).
      s.addImage({ data: images.diagram, x: 8.15, y: 1.15, w: 4.6, h: 3.25 });
    }
    OUR_SERVICES.forEach((svc, i) => {
      const x = 0.5 + i * 4.15;
      const title = ov(overrides, `offer-service-${i}-title`, svc.title);
      const desc = ov(overrides, `offer-service-${i}-desc`, svc.desc);
      s.addShape('roundRect', {
        x,
        y: 3.55,
        w: 3.95,
        h: 3.3,
        fill: { color: CARD },
        rectRadius: 0.1,
      });
      s.addShape('rect', {
        x,
        y: 3.55,
        w: 0.1,
        h: 3.3,
        fill: { color: GOLD },
        line: { color: GOLD },
      });
      s.addText(title.toUpperCase(), {
        x: x + 0.3,
        y: 3.75,
        w: 3.45,
        h: 0.55,
        fontFace: FONT,
        fontSize: 14,
        color: NAVY,
        bold: true,
      });
      s.addText(desc, {
        x: x + 0.3,
        y: 4.4,
        w: 3.45,
        h: 2.15,
        fontFace: FONT,
        fontSize: 13,
        color: SLATE,
      });
    });
  };

  // ── 5. Financial benefits ───────────────────────────────────────────────
  sectionBuilders['financial-benefits'] = () => {
    if (!p.roi) return;
    const r = p.roi;
    const s = newSlide();
    addSectionTitle(s, 'Financial Benefits & Savings', 'Returns');
    const sizeKw =
      r.inputs.systemSizeKw > 0
        ? r.inputs.systemSizeKw
        : p.systemSizeKw || p.roiAutofill?.systemSizeKw || 0;
    const financialHero = ov(
      overrides,
      'financial-hero',
      `The proposed ${proposalForHeading(sizeKw, p.systemType)} is projected to generate ${r.annualGeneration.toLocaleString('en-IN')} kWh in Year 1, with annual savings of ${fmtINR(r.annualSavings)} and 25-year cumulative savings of ${fmtINR(r.totalSavings25Years)} (ROI ${r.roiPercent.toFixed(1)}%).`,
    );
    s.addText(financialHero, {
      x: 0.5,
      y: 1.05,
      w: 12.3,
      h: 0.55,
      fontFace: FONT,
      fontSize: 12,
      color: SLATE,
    });
    const kpis = [
      { label: 'Annual Generation', value: `${r.annualGeneration.toLocaleString('en-IN')} kWh` },
      { label: 'Year-1 Savings', value: fmtINR(r.annualSavings) },
      { label: 'Payback Period', value: `${r.paybackYears.toFixed(1)} yrs` },
      { label: '25-Year Savings', value: fmtINR(r.totalSavings25Years) },
      { label: 'ROI', value: `${r.roiPercent.toFixed(1)}%` },
      { label: 'CO₂ Offset', value: `${r.co2OffsetTons.toFixed(1)} T` },
    ];
    kpis.forEach((k, i) => {
      const x = 0.5 + (i % 3) * 4.15;
      const y = 1.7 + Math.floor(i / 3) * 1.35;
      s.addShape('roundRect', {
        x,
        y,
        w: 3.95,
        h: 1.2,
        fill: { color: i % 2 === 0 ? NAVY : CARD },
        rectRadius: 0.08,
      });
      s.addText(k.label.toUpperCase(), {
        x: x + 0.2,
        y: y + 0.14,
        w: 3.55,
        h: 0.28,
        fontFace: FONT,
        fontSize: 11,
        color: i % 2 === 0 ? GOLD : MUTED,
        bold: true,
      });
      s.addText(k.value, {
        x: x + 0.2,
        y: y + 0.45,
        w: 3.55,
        h: 0.55,
        fontFace: FONT,
        fontSize: 20,
        color: i % 2 === 0 ? WHITE : NAVY,
        bold: true,
      });
    });
    const lcoe = ov(
      overrides,
      'financial-p1',
      `Levelised Cost of Energy (LCOE): At ₹${r.lcoe.toFixed(4)}/kWh, this system generates electricity at a fraction of the current grid tariff of ₹${r.inputs.tariff}/kWh — locking in energy cost savings that grow every year as tariffs escalate.`,
    );
    s.addText(lcoe, {
      x: 0.5,
      y: 4.5,
      w: 12.3,
      h: 0.65,
      fontFace: FONT,
      fontSize: 12,
      color: SLATE,
    });
    s.addText(
      ov(
        overrides,
        'financial-p2',
        `Tariff escalation advantage: With an assumed annual tariff escalation of ${r.inputs.escalationPercent}%, your savings increase every year — making solar an inflation-proof investment that delivers compounding returns over its 25-year operational life.`,
      ),
      {
        x: 0.5,
        y: 5.25,
        w: 12.3,
        h: 0.65,
        fontFace: FONT,
        fontSize: 12,
        color: MUTED,
      },
    );

    const rows = r.yearlyBreakdown ?? [];
    const pickYears = [1, 5, 10, 15, 20, 25];
    const picked = pickYears
      .map((yr) => rows.find((row) => row.year === yr))
      .filter((row): row is NonNullable<(typeof rows)[number]> => !!row);
    if (picked.length > 0 || rows.length > 0) {
      const s2 = newSlide();
      addSectionTitle(s2, '25-Year Savings Snapshot', 'Projection');

      const chartDataUrl = renderCumulativeSavingsChartPng({
        rows,
        projectCost: r.inputs.projectCost,
        width: 1278,
        height: 420,
      });
      const tableY = chartDataUrl ? 4.55 : 1.2;
      if (chartDataUrl) {
        s2.addImage({
          data: chartDataUrl,
          x: 0.5,
          y: 1.1,
          w: 12.3,
          h: 3.25,
        });
      }

      if (picked.length > 0) {
        s2.addTable(
          [
            [
              { text: 'Year', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
              { text: 'Generation', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
              { text: 'Annual Savings', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
              { text: 'Cumulative', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
            ],
            ...picked.map((row, i) => [
              {
                text: String(row.year),
                options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: NAVY, bold: true },
              },
              {
                text: `${Math.round(row.generation).toLocaleString('en-IN')} kWh`,
                options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: SLATE },
              },
              {
                text: fmtINR(row.savings),
                options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: SLATE },
              },
              {
                text: fmtINR(row.cumulativeSavings),
                options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: NAVY, bold: true },
              },
            ]),
          ],
          {
            x: 0.5,
            y: tableY,
            w: 12.3,
            colW: [2.2, 3.4, 3.35, 3.35],
            border: { pt: 0.4, color: 'E2E8F0' },
            fontFace: FONT,
            fontSize: 12,
            align: 'left',
            valign: 'middle',
          },
        );
      }
    }
  };

  // ── 6. Environmental ────────────────────────────────────────────────────
  sectionBuilders['environmental-impact'] = () => {
    if (!opt('environmental-impact')) return;
    const s = newSlide();
    addSectionTitle(s, 'Environmental Impact', 'Sustainability');
    const name = p.customer.customerName || 'your organisation';
    const co2 = p.roi?.co2OffsetTons;
    const gen = p.roi?.annualGeneration;
    const envIntro = ov(
      overrides,
      'env-intro',
      `By harnessing solar energy, ${name} will make a meaningful contribution to environmental sustainability.`,
    );
    s.addText(envIntro, {
      x: 0.5,
      y: 1.05,
      w: 12.3,
      h: 0.45,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
    });
    const cards = [
      {
        title: 'Carbon Footprint Reduction',
        body: co2
          ? `Over 25 years the system offsets about ${co2.toFixed(1)} tonnes of CO₂.`
          : 'The plant reduces carbon emissions across its 25-year life.',
      },
      {
        title: 'Clean Energy Generation',
        body: gen
          ? `${gen.toLocaleString('en-IN')} kWh of renewable electricity every year.`
          : 'Clean electricity generated on site, year after year.',
      },
      {
        title: 'National Solar Mission Alignment',
        body: `Aligns with India's National Solar Mission and ${name}'s sustainability goals.`,
      },
      {
        title: 'Long-Term Sustainability',
        body: 'Designed for 25 years of yield, with monitoring and after-sales support.',
      },
    ];
    cards.forEach((c, i) => {
      const x = 0.5 + (i % 2) * 6.2;
      const y = 1.55 + Math.floor(i / 2) * 2.55;
      const title = ov(overrides, `env-bullet-${i}-title`, c.title);
      const body = ov(overrides, `env-bullet-${i}-body`, c.body);
      s.addShape('roundRect', {
        x,
        y,
        w: 5.95,
        h: 2.35,
        fill: { color: i % 2 === 0 ? CARD : LIGHT },
        rectRadius: 0.1,
      });
      s.addText(title.toUpperCase(), {
        x: x + 0.3,
        y: y + 0.28,
        w: 5.35,
        h: 0.4,
        fontFace: FONT,
        fontSize: 13,
        color: NAVY,
        bold: true,
      });
      s.addText(body, {
        x: x + 0.3,
        y: y + 0.8,
        w: 5.35,
        h: 1.3,
        fontFace: FONT,
        fontSize: 14,
        color: SLATE,
      });
    });
  };

  // ── 7. Roof layout ──────────────────────────────────────────────────────
  sectionBuilders['roof-layout'] = () => {
    if (!options?.roofLayout || !images.roof) return;
    const layout = options.roofLayout;
    const s = newSlide();
    addSectionTitle(s, 'Proposed Roof Layout', 'Site');
    s.addImage({ data: images.roof, x: 0.5, y: 1.2, w: 7.6, h: 5.5 });
    const stats = [
      ['Roof area', `${Number(layout.roof_area_m2).toFixed(1)} m²`],
      ['Usable area', `${Number(layout.usable_area_m2).toFixed(1)} m²`],
      ['Panel count', String(layout.panel_count)],
      ...(capacityKw > 0 ? [['System size', `${capacityKw} kW`]] : []),
    ];
    stats.forEach((row, i) => {
      const y = 1.2 + i * 1.15;
      s.addShape('roundRect', {
        x: 8.35,
        y,
        w: 4.45,
        h: 1.0,
        fill: { color: CARD },
        rectRadius: 0.08,
      });
      s.addText(row[0].toUpperCase(), {
        x: 8.55,
        y: y + 0.12,
        w: 4.05,
        h: 0.28,
        fontFace: FONT,
        fontSize: 10,
        color: MUTED,
        bold: true,
      });
      s.addText(row[1], {
        x: 8.55,
        y: y + 0.4,
        w: 4.05,
        h: 0.45,
        fontFace: FONT,
        fontSize: 18,
        color: NAVY,
        bold: true,
      });
    });
  };

  // ── 8. Process ──────────────────────────────────────────────────────────
  sectionBuilders['our-process'] = () => {
    if (!opt('our-process')) return;
    const s = newSlide();
    addSectionTitle(s, 'Our Process', 'Delivery');
    s.addText(
      ov(
        overrides,
        'our-process-intro',
        'The Rayenna journey is clear and easy — from consultation to ongoing support.',
      ),
      {
        x: 0.5,
        y: contentTop(true),
        w: 12.3,
        h: 0.55,
        fontFace: FONT,
        fontSize: 13,
        color: SLATE,
      },
    );
    OUR_PROCESS_STEPS.forEach((step, i) => {
      const x = 0.5 + i * 2.5;
      const title = ov(overrides, `process-step-${i}-title`, step.title);
      const desc = ov(overrides, `process-step-${i}-desc`, step.desc);
      s.addShape('ellipse', {
        x: x + 0.85,
        y: 1.9,
        w: 0.55,
        h: 0.55,
        fill: { color: NAVY },
      });
      s.addText(String(i + 1), {
        x: x + 0.85,
        y: 1.98,
        w: 0.55,
        h: 0.4,
        fontFace: FONT,
        fontSize: 14,
        color: GOLD,
        bold: true,
        align: 'center',
      });
      s.addText(title, {
        x,
        y: 2.6,
        w: 2.35,
        h: 0.45,
        fontFace: FONT,
        fontSize: 13,
        color: NAVY,
        bold: true,
        align: 'center',
      });
      s.addText(desc, {
        x,
        y: 3.1,
        w: 2.35,
        h: 2.4,
        fontFace: FONT,
        fontSize: 12,
        color: SLATE,
        align: 'center',
      });
    });
  };

  // ── 9. Scope ────────────────────────────────────────────────────────────
  sectionBuilders['scope-of-work'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'Scope of Work', 'Delivery');
    s.addText(ov(overrides, 'scope-intro', scopeText(p)), {
      x: 0.5,
      y: 1.05,
      w: 12.3,
      h: 0.45,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
    });
    resolveScopeSectionsForExport(p.systemType, overrides).forEach((sec, i) => {
      const x = 0.5 + (i % 2) * 6.2;
      const y = 1.55 + Math.floor(i / 2) * 2.65;
      s.addShape('roundRect', {
        x,
        y,
        w: 5.95,
        h: 2.45,
        fill: { color: LIGHT },
        rectRadius: 0.08,
      });
      s.addText(sec.title, {
        x: x + 0.25,
        y: y + 0.12,
        w: 5.45,
        h: 0.32,
        fontFace: FONT,
        fontSize: 14,
        color: NAVY,
        bold: true,
      });
      s.addText(sec.items.map((item) => `•  ${item}`).join('\n'), {
        x: x + 0.25,
        y: y + 0.48,
        w: 5.45,
        h: 1.8,
        fontFace: FONT,
        fontSize: 12,
        color: SLATE,
      });
    });
  };

  // ── Responsibility matrix ───────────────────────────────────────────────
  sectionBuilders['responsibility-matrix'] = () => {
    if (!opt('responsibility-matrix')) return;
    const s = newSlide();
    addSectionTitle(s, 'Responsibility Matrix', 'Scope');
    const raci = resolveRaciRows(overrides);
    s.addTable(
      [
        [
          { text: '#', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
          { text: 'Description', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
          { text: 'Rayenna', options: { fill: { color: NAVY }, color: WHITE, bold: true, align: 'center' } },
          { text: 'Client', options: { fill: { color: NAVY }, color: WHITE, bold: true, align: 'center' } },
        ],
        ...raci.map((r, i) => [
          {
            text: String(i + 1),
            options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: MUTED },
          },
          {
            text: r.description,
            options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: SLATE },
          },
          {
            text: r.rayenna ? 'Yes' : '—',
            options: {
              fill: { color: i % 2 ? LIGHT : WHITE },
              color: NAVY,
              align: 'center' as const,
              bold: true,
            },
          },
          {
            text: r.client ? 'Yes' : '—',
            options: {
              fill: { color: i % 2 ? LIGHT : WHITE },
              color: 'B45309',
              align: 'center' as const,
              bold: true,
            },
          },
        ]),
      ],
      {
        x: 0.4,
        y: 1.15,
        w: 12.5,
        colW: [0.6, 8.3, 1.8, 1.8],
        border: { pt: 0.3, color: 'E2E8F0' },
        fontFace: FONT,
        fontSize: 10,
        valign: 'middle',
      },
    );
  };

  // ── Custom sections (text + embedded images — mirror DOCX data-URI path) ─
  sectionBuilders['custom-sections'] = () => {
    const custom = (options?.customSectionsBeforeBoq ?? []).filter(customSectionHasExportableContent);
    const contentX = 0.5;
    const contentW = 12.3;
    const slideBottom = 7.2;
    const y0 = contentTop(true);

    custom.forEach((sec) => {
      const plain = htmlToPlainText(sec.bodyHtml || '');
      const imagesFromHtml = extractCustomSectionImages(sec.bodyHtml || '');
      const poster =
        sec.mediaPosterUrl && normalizePptImageDataUri(sec.mediaPosterUrl)
          ? [normalizePptImageDataUri(sec.mediaPosterUrl)!]
          : [];
      const imgs = [...imagesFromHtml, ...poster.filter((p) => !imagesFromHtml.includes(p))];

      const s = newSlide();
      addSectionTitle(s, sec.title.trim() || 'Additional Section', 'Project notes');

      let imgTop = y0;
      if (plain) {
        // Short captions get a tight band so panel images stay large; text-only uses full height.
        const lineGuess = Math.max(1, plain.split(/\n+/).filter((l) => l.trim()).length);
        const textH =
          imgs.length > 0
            ? Math.min(1.55, Math.max(0.55, lineGuess * 0.32 + 0.15))
            : slideBottom - y0;
        s.addText(plain, {
          x: contentX,
          y: y0,
          w: contentW,
          h: textH,
          fontFace: FONT,
          fontSize: 14,
          color: SLATE,
          valign: 'top',
        });
        imgTop = y0 + textH + 0.12;
      }

      if (imgs.length === 0) {
        if (!plain) {
          s.addText(' ', {
            x: contentX,
            y: y0,
            w: contentW,
            h: 1,
            fontFace: FONT,
            fontSize: 14,
            color: SLATE,
          });
        }
        return;
      }

      const placeImage = (slide: PptxGenJS.Slide, data: string, top: number) => {
        const maxH = Math.max(1.8, slideBottom - top);
        // Full content width, landscape-friendly — no letterbox bars / no overlap with title.
        const w = contentW;
        const h = Math.min(maxH, w * (9 / 16), 5.4);
        const x = contentX;
        try {
          slide.addImage({ data, x, y: top, w, h });
        } catch {
          /* bad/truncated data URI — keep text slide */
        }
      };

      placeImage(s, imgs[0]!, imgTop);

      // Extra images on continuation slides so nothing overlaps.
      for (let i = 1; i < imgs.length; i++) {
        const cont = newSlide();
        addSectionTitle(
          cont,
          `${sec.title.trim() || 'Additional Section'} (${i + 1})`,
          'Project notes',
        );
        placeImage(cont, imgs[i]!, y0);
      }
    });
  };

  // ── Technical Details ───────────────────────────────────────────────────
  sectionBuilders['technical-details'] = () => {
    if (!opt('technical-details')) return;
    const cards = resolveTechDetailCards(p, overrides, options?.bomComments);
    if (cards.length) {
      const s = newSlide();
      addSectionTitle(s, 'Technical Details', 'Components');
      cards.slice(0, 4).forEach((c, i) => {
        const x = 0.5 + (i % 2) * 6.2;
        const y = 1.25 + Math.floor(i / 2) * 2.7;
        const rowLines = c.rows.map((r) => `${r.label}: ${r.value}`);
        const bodyH = Math.min(2.0, 0.35 + rowLines.length * 0.28);
        const boxH = Math.min(2.55, 0.5 + bodyH);
        s.addShape('roundRect', {
          x,
          y,
          w: 5.95,
          h: boxH,
          fill: { color: LIGHT },
          rectRadius: 0.08,
        });
        s.addShape('rect', {
          x,
          y,
          w: 5.95,
          h: 0.42,
          fill: { color: NAVY },
        });
        s.addText(c.title.toUpperCase(), {
          x: x + 0.15,
          y: y + 0.08,
          w: 5.65,
          h: 0.3,
          fontFace: FONT,
          fontSize: 12,
          color: GOLD,
          bold: true,
        });
        s.addText(rowLines.join('\n'), {
          x: x + 0.2,
          y: y + 0.55,
          w: 5.55,
          h: bodyH,
          fontFace: FONT,
          fontSize: 12,
          color: SLATE,
          valign: 'top',
        });
      });
      s.addText(techDetailsFootnote(overrides), {
        x: 0.5,
        y: 6.7,
        w: 12.3,
        h: 0.28,
        fontFace: FONT,
        fontSize: 10,
        color: 'B91C1C',
      });
    }
  };

  // ── BOQ ─────────────────────────────────────────────────────────────────
  sectionBuilders['bom'] = () => {
    if (p.bom.length === 0) return;
    const grouped = CATEGORIES.map(({ value, label }) => ({
      cat: value,
      label,
      rows: p.bom.filter((r) => r.category === value),
    })).filter((g) => g.rows.length > 0);

    const header: PptxGenJS.TableRow = [
      { text: '#', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
      { text: 'Item', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
      { text: 'Specification', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
      { text: 'Qty', options: { fill: { color: NAVY }, color: WHITE, bold: true } },
    ];
    const allRows: PptxGenJS.TableRow[] = [];
    let serial = 0;
    grouped.forEach(({ cat, label, rows }) => {
      allRows.push([
        {
          text: label.toUpperCase(),
          options: { fill: { color: GOLD }, color: NAVY, bold: true, colspan: 4 },
        },
      ]);
      rows.forEach((item) => {
        serial += 1;
        const stripe = serial % 2 ? WHITE : LIGHT;
        allRows.push([
          { text: String(serial), options: { fill: { color: stripe }, color: MUTED } },
          { text: item.itemName, options: { fill: { color: stripe }, color: NAVY, bold: true } },
          {
            text: item.specification || '—',
            options: { fill: { color: stripe }, color: SLATE },
          },
          { text: item.quantity, options: { fill: { color: stripe }, color: SLATE, align: 'right' } },
        ]);
      });
      const note = options?.bomComments?.[cat];
      if (note) {
        allRows.push([
          {
            text: `Note: ${note}`,
            options: { fill: { color: 'FEF3C7' }, color: SLATE, italic: true, colspan: 4 },
          },
        ]);
      }
    });

    const PAGE = 9;
    for (let i = 0; i < allRows.length; i += PAGE) {
      const chunk = allRows.slice(i, i + PAGE);
      const s = newSlide();
      addSectionTitle(
        s,
        i === 0 ? 'Bill of Quantities' : 'Bill of Quantities (continued)',
        'Equipment',
      );
      s.addTable([header, ...chunk], {
        x: 0.5,
        y: 1.15,
        w: 12.3,
        colW: [0.7, 4.0, 6.1, 1.5],
        border: { pt: 0.35, color: 'E2E8F0' },
        fontFace: FONT,
        fontSize: 11,
        valign: 'middle',
        align: 'left',
      });
    }
  };

  // ── Commercials waterfall ───────────────────────────────────────────────
  sectionBuilders['commercials'] = () => {
    const commercials = buildCommercialsWaterfall(p, overrides);
    if (!commercials) return;
    const s = newSlide();
    addSectionTitle(s, 'Commercials', 'Investment');
    const rows: PptxGenJS.TableRow[] = [
      [
        { text: commercials.description, options: { fill: { color: WHITE }, color: SLATE } },
        {
          text: fmtINRFull(commercials.preGst),
          options: { fill: { color: WHITE }, color: NAVY, bold: true, align: 'right' },
        },
      ],
      [
        { text: commercials.gstLabel, options: { fill: { color: LIGHT }, color: '1D4ED8' } },
        {
          text: fmtINRFull(commercials.gstAmount),
          options: { fill: { color: LIGHT }, color: '1D4ED8', bold: true, align: 'right' },
        },
      ],
      [
        {
          text: 'Total project cost (incl. GST)',
          options: { fill: { color: WHITE }, color: NAVY, bold: true },
        },
        {
          text: fmtINRFull(commercials.grandRounded),
          options: { fill: { color: WHITE }, color: NAVY, bold: true, align: 'right' },
        },
      ],
    ];
    if (commercials.showSubsidy) {
      rows.push(
        [
          {
            text: 'Subsidy eligible',
            options: { fill: { color: 'FEF3C7' }, color: '92400E' },
          },
          {
            text: `(−) ${fmtINRFull(commercials.subsidyAmt)}`,
            options: { fill: { color: 'FEF3C7' }, color: '92400E', bold: true, align: 'right' },
          },
        ],
        [
          {
            text: 'Effective price after subsidy',
            options: { fill: { color: 'D1FAE5' }, color: '065F46', bold: true },
          },
          {
            text: fmtINRFull(commercials.effectiveAfterSubsidy),
            options: { fill: { color: 'D1FAE5' }, color: '065F46', bold: true, align: 'right' },
          },
        ],
      );
    }
    rows.push([
      {
        text: 'PAYABLE TO RAYENNA ENERGY',
        options: { fill: { color: NAVY }, color: WHITE, bold: true },
      },
      {
        text: fmtINRFull(commercials.payableToRayenna),
        options: { fill: { color: NAVY }, color: GOLD, bold: true, align: 'right' },
      },
    ]);
    s.addTable(rows, {
      x: 0.5,
      y: 1.15,
      w: 12.3,
      colW: [8.8, 3.5],
      border: { pt: 0.4, color: 'E2E8F0' },
      fontFace: FONT,
      fontSize: 13,
      valign: 'middle',
    });
    s.addText(`In words (payable): ${commercials.payableInWords}`, {
      x: 0.5,
      y: 5.35,
      w: 12.3,
      h: 0.35,
      fontFace: FONT,
      fontSize: 11,
      color: MUTED,
      italic: true,
    });
    s.addText(subsidyCreditNote(overrides), {
      x: 0.5,
      y: 5.7,
      w: 12.3,
      h: 0.4,
      fontFace: FONT,
      fontSize: 11,
      color: '92400E',
    });
    const fees = resolveAuthorityFees(commercials.sizeKw, overrides);
    s.addText('Authority / DISCOM fees', {
      x: 0.5,
      y: 6.15,
      w: 12.3,
      h: 0.25,
      fontFace: FONT,
      fontSize: 12,
      color: NAVY,
      bold: true,
    });
    s.addText(fees.map((f) => `${f.label}: ${f.amountLabel}`).join('   ·   '), {
      x: 0.5,
      y: 6.4,
      w: 12.3,
      h: 0.4,
      fontFace: FONT,
      fontSize: 11,
      color: SLATE,
    });
  };

  // ── Payment milestones ──────────────────────────────────────────────────
  sectionBuilders['payment-milestones'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'Payment Terms', 'Engagement');
    const milestones = resolvePaymentMilestones(overrides);
    s.addTable(
      milestones.map((m) => [
        {
          text: `${m.percent}%`,
          options: { fill: { color: LIGHT }, color: NAVY, bold: true },
        },
        { text: m.trigger, options: { fill: { color: WHITE }, color: SLATE } },
      ]),
      {
        x: 0.5,
        y: 1.3,
        w: 12.3,
        colW: [1.6, 10.7],
        border: { pt: 0.3, color: 'E2E8F0' },
        fontFace: FONT,
        fontSize: 14,
        valign: 'middle',
      },
    );
  };

  // ── Warranty ────────────────────────────────────────────────────────────
  sectionBuilders['warranty'] = () => {
    if (!opt('warranty')) return;
    const warranty = buildWarrantyRows(p, overrides, options?.bomComments);
    if (!warranty.length) return;
    const s = newSlide();
    addSectionTitle(s, 'Warranty', 'Engagement');
    s.addTable(
      warranty.map((r) => [
        { text: r.label, options: { fill: { color: LIGHT }, color: NAVY, bold: true } },
        { text: r.detail, options: { fill: { color: WHITE }, color: SLATE } },
      ]),
      {
        x: 0.5,
        y: 1.3,
        w: 12.3,
        colW: [3.6, 8.7],
        border: { pt: 0.3, color: 'E2E8F0' },
        fontFace: FONT,
        fontSize: 13,
        valign: 'middle',
      },
    );
  };

  // ── Delivery terms ──────────────────────────────────────────────────────
  sectionBuilders['delivery-terms'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'Material Delivery Period', 'Engagement');
    s.addText(DELIVERY_TERMS[0], {
      x: 0.5,
      y: contentTop(true),
      w: 12.3,
      h: 1.5,
      fontFace: FONT,
      fontSize: 16,
      color: SLATE,
      valign: 'top',
    });
  };

  // ── Offer validity ──────────────────────────────────────────────────────
  sectionBuilders['offer-validity'] = () => {
    if (!opt('offer-validity')) return;
    const s = newSlide();
    addSectionTitle(s, 'Offer Validity', 'Engagement');
    s.addText(resolveOfferValidity(overrides), {
      x: 0.5,
      y: contentTop(true),
      w: 12.3,
      h: 1.0,
      fontFace: FONT,
      fontSize: 16,
      color: SLATE,
      valign: 'top',
    });
  };

  // ── Account ─────────────────────────────────────────────────────────────
  sectionBuilders['account-details'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'Account Details', 'Bank');
    s.addTable(
      [
        ['Name', 'Rayenna Energy Private Limited'],
        ['Type', 'Current Account'],
        ['Bank', 'Axis Bank Limited'],
        ['Account Number', '924020063493172'],
        ['IFSC Code', 'UTIB0000827'],
      ].map((row, i) => [
        {
          text: row[0],
          options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: MUTED, bold: true },
        },
        {
          text: row[1],
          options: { fill: { color: i % 2 ? LIGHT : WHITE }, color: NAVY, bold: true },
        },
      ]),
      {
        x: 0.5,
        y: 1.3,
        w: 12.3,
        colW: [3.5, 8.8],
        border: { pt: 0.35, color: 'E2E8F0' },
        fontFace: FONT,
        fontSize: 16,
        valign: 'middle',
      },
    );
  };

  // ── Terms & Conditions ──────────────────────────────────────────────────
  sectionBuilders['terms-and-conditions'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'Terms & Conditions', 'Offer');
    s.addText(
      TERMS_AND_CONDITIONS.map((item, i) => `${i + 1}.  ${item}`).join('\n'),
      {
        x: 0.5,
        y: 1.2,
        w: 12.3,
        h: 5.6,
        fontFace: FONT,
        fontSize: 12,
        color: SLATE,
      },
    );
  };

  // ── Service details ─────────────────────────────────────────────────────
  sectionBuilders['service-details'] = () => {
    if (!opt('service-details')) return;
    const override = overrides?.['list-service-details'];
    const items = override ? override.split('\n').filter(Boolean) : SERVICE_DETAILS;
    if (!items.length) return;
    const s = newSlide();
    addSectionTitle(s, 'Service Details', 'Offer');
    s.addText(items.map((item, i) => `${i + 1}.  ${item}`).join('\n\n'), {
      x: 0.5,
      y: 1.2,
      w: 12.3,
      h: 5.6,
      fontFace: FONT,
      fontSize: 14,
      color: SLATE,
      valign: 'top',
    });
  };

  // ── Key points ──────────────────────────────────────────────────────────
  sectionBuilders['key-points'] = () => {
    if (!opt('key-points')) return;
    const s = newSlide();
    addSectionTitle(s, 'Key Points', 'Offer');
    s.addText(
      resolveKeyPoints(overrides)
        .map((item, i) => `${i + 1}.  ${item}`)
        .join('\n\n'),
      {
        x: 0.5,
        y: 1.2,
        w: 12.3,
        h: 5.6,
        fontFace: FONT,
        fontSize: 12,
        color: SLATE,
        valign: 'top',
      },
    );
  };

  // ── Exclusions ──────────────────────────────────────────────────────────
  sectionBuilders['exclusions'] = () => {
    if (!opt('exclusions')) return;
    const s = newSlide();
    addSectionTitle(s, 'Exclusions', 'Offer');
    s.addText(
      resolveExclusions(overrides)
        .map((item, i) => `${i + 1}.  ${item}`)
        .join('\n\n'),
      {
        x: 0.5,
        y: 1.2,
        w: 12.3,
        h: 5.6,
        fontFace: FONT,
        fontSize: 11,
        color: SLATE,
        valign: 'top',
      },
    );
  };

  // ── Closing note (body position follows sectionOrder; Thank-you slide stays last) ──
  sectionBuilders['closing-note'] = () => {
    const s = newSlide();
    addSectionTitle(s, 'Closing Note', 'Offer');
    const hasHero = !!images.closingSolar;
    // Letter left, image right — professional proposal closing layout.
    const textX = 0.5;
    const textW = hasHero ? 8.6 : 12.3;
    const y0 = contentTop(true);
    if (hasHero) {
      s.addImage({
        data: images.closingSolar!,
        x: 10.35,
        y: y0,
        w: 2.45,
        h: 2.45,
      });
    }
    const override = overrides?.['section-closing-note']?.trim();
    const stock = closingText(p);
    if (
      override &&
      override !== stock.trim() &&
      !isCollapsedClosingNote(override)
    ) {
      s.addText(override, {
        x: textX,
        y: y0,
        w: textW,
        h: 5.5,
        fontFace: FONT,
        fontSize: 13,
        color: SLATE,
        valign: 'top',
      });
      return;
    }
    const m = closingNoteModel(p);
    s.addText(m.para1, {
      x: textX,
      y: y0,
      w: textW,
      h: 0.95,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
      valign: 'top',
    });
    s.addText(m.para2, {
      x: textX,
      y: y0 + 1.05,
      w: textW,
      h: 0.5,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
      valign: 'top',
    });
    s.addText(m.contactIntro, {
      x: textX,
      y: y0 + 1.65,
      w: textW,
      h: 0.32,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
    });
    s.addText(`📞  ${m.phone}      📧  ${m.email}      🌐  ${m.website}`, {
      x: textX,
      y: y0 + 2.05,
      w: textW,
      h: 0.35,
      fontFace: FONT,
      fontSize: 12,
      color: NAVY,
    });
    s.addText(m.thankYou, {
      x: textX,
      y: y0 + 2.6,
      w: textW,
      h: 0.35,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
    });
    s.addText(m.regards, {
      x: textX,
      y: y0 + 3.1,
      w: textW,
      h: 0.3,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
    });
    s.addText(`${m.team}\n${m.company}`, {
      x: textX,
      y: y0 + 3.7,
      w: textW,
      h: 0.6,
      fontFace: FONT,
      fontSize: 13,
      color: NAVY,
      bold: true,
      valign: 'top',
    });
  };

  // ── Subsidy disclaimer ──────────────────────────────────────────────────
  sectionBuilders['subsidy-disclaimer'] = () => {
    if (!opt('subsidy-disclaimer')) return;
    const s = newSlide();
    addSectionTitle(s, 'Subsidy Disclaimer and Payment Terms', 'Offer');
    s.addText(SUBSIDY_DISCLAIMER_TEXT, {
      x: 0.5,
      y: 1.2,
      w: 12.3,
      h: 5.6,
      fontFace: FONT,
      fontSize: 13,
      color: SLATE,
      valign: 'top',
    });
  };

  // ── Body sections in user-defined order (same map as preview / Save) ─────
  const hasCustomSections = (options?.customSectionsBeforeBoq ?? []).some(
    customSectionHasExportableContent,
  );
  for (const id of pptOrderedBodySectionIds(
    options?.sectionOrder,
    options?.includedOptionalSections,
    {
      hasBom: p.bom.length > 0,
      includeRoof: !!options?.roofLayout,
      hasCustomSections,
    },
  )) {
    sectionBuilders[id]?.();
  }

  // ── 16. Closing ─────────────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    s.background = { color: NAVY };
    s.addShape('rect', {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.1,
      fill: { color: GOLD },
      line: { color: GOLD },
    });
    s.addText('Thank you', {
      x: 0.7,
      y: 1.5,
      w: 11.8,
      h: 0.7,
      fontFace: FONT,
      fontSize: 36,
      color: GOLD,
      bold: true,
    });
    s.addText(
      `We look forward to partnering with ${p.customer.customerName || 'you'} on this journey towards clean, sustainable energy.`,
      {
        x: 0.7,
        y: 2.35,
        w: 11.8,
        h: 1.1,
        fontFace: FONT,
        fontSize: 18,
        color: WHITE,
      },
    );
    s.addText(
      '+91 7907 369 304\nsales@rayenna.energy\nwww.rayennaenergy.com',
      {
        x: 0.7,
        y: 3.7,
        w: 11.8,
        h: 1.3,
        fontFace: FONT,
        fontSize: 16,
        color: 'E2E8F0',
      },
    );
  }

  await pptx.writeFile({ fileName: `${proposalDownloadStem(p)}.pptx` });
}

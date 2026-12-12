/**
 * Company Details context for Proposal Engine documents.
 * Fetches CRM GET /api/company-details/context; falls back to non-sensitive defaults
 * (never includes a bank account number).
 */
import { apiFetch } from './api/core';

export type PeCompanyContext = {
  legalName: string;
  brandName: string;
  tagline: string;
  gstin: string;
  registeredAddressFull: string;
  city: string;
  phone: string;
  email: string;
  website: string;
  websiteUrl: string;
  bankHolderName: string;
  bankAccountType: string;
  bankName: string;
  /** Full account number for customer-facing proposals (from Company Details context). */
  bankAccountNumber: string;
  bankIfsc: string;
  signatoryName: string;
  signatoryDesignation: string;
  logoUrl: string;
  documentFooterText: string;
  placeholders: Record<string, string>;
  /** Raw API payload for proposalView snapshot. */
  snapshot: Record<string, unknown>;
};

/** Non-sensitive fallbacks aligned with CRM seed — NO account number. */
export const COMPANY_CONTEXT_FALLBACK: PeCompanyContext = {
  legalName: 'Rayenna Energy Private Limited',
  brandName: 'Rayenna Energy',
  tagline: 'The Responsible Energy Company',
  gstin: '32AANCR8677A1Z6',
  registeredAddressFull:
    '3329/52, Ray Bhawan, NH Bypass, Thykoodam, Kochi, Ernakulam, Kerala, 682019, India',
  city: 'Kochi',
  phone: '+91 7907 369 304',
  email: 'sales@rayenna.energy',
  website: 'www.rayennaenergy.com',
  websiteUrl: 'https://www.rayennaenergy.com',
  bankHolderName: 'Rayenna Energy Private Limited',
  bankAccountType: 'Current Account',
  bankName: 'Axis Bank Limited',
  bankAccountNumber: '',
  bankIfsc: 'UTIB0000827',
  signatoryName: 'Sales Team',
  signatoryDesignation: 'Sales',
  logoUrl: '/rayenna_logo.jpg',
  documentFooterText: 'Rayenna Energy Private Limited · Confidential',
  placeholders: {},
  snapshot: {},
};

let cached: PeCompanyContext | null = null;
let inflight: Promise<PeCompanyContext> | null = null;

function accountTypeLabel(raw: string | null | undefined): string {
  const t = String(raw ?? 'CURRENT').toUpperCase();
  if (t === 'CURRENT') return 'Current Account';
  if (t === 'SAVINGS') return 'Savings Account';
  return t || 'Current Account';
}

export function mapApiCompanyContext(api: any): PeCompanyContext {
  const bank = api?.bank ?? null;
  const contact = api?.contact ?? null;
  const registered = api?.registeredAddress ?? null;
  return {
    legalName: api?.legalName || COMPANY_CONTEXT_FALLBACK.legalName,
    brandName: api?.brandName || COMPANY_CONTEXT_FALLBACK.brandName,
    tagline: api?.tagline || COMPANY_CONTEXT_FALLBACK.tagline,
    gstin: api?.gstin || COMPANY_CONTEXT_FALLBACK.gstin,
    registeredAddressFull:
      api?.registeredAddressFull || COMPANY_CONTEXT_FALLBACK.registeredAddressFull,
    city: registered?.city || COMPANY_CONTEXT_FALLBACK.city,
    phone: contact?.mainPhone || COMPANY_CONTEXT_FALLBACK.phone,
    email: contact?.salesEmail || COMPANY_CONTEXT_FALLBACK.email,
    website: contact?.website || COMPANY_CONTEXT_FALLBACK.website,
    websiteUrl: contact?.websiteUrl || COMPANY_CONTEXT_FALLBACK.websiteUrl,
    bankHolderName: bank?.holderName || COMPANY_CONTEXT_FALLBACK.bankHolderName,
    bankAccountType: accountTypeLabel(bank?.accountType),
    bankName: bank?.bankName || COMPANY_CONTEXT_FALLBACK.bankName,
    bankAccountNumber:
      (typeof bank?.accountNumber === 'string' && bank.accountNumber.trim()) ||
      (typeof api?.placeholders?.['bank.account_number'] === 'string' &&
        api.placeholders['bank.account_number'].trim()) ||
      '',
    bankIfsc: bank?.ifsc || COMPANY_CONTEXT_FALLBACK.bankIfsc,
    signatoryName: api?.signatory?.name || COMPANY_CONTEXT_FALLBACK.signatoryName,
    signatoryDesignation:
      api?.signatory?.designation || COMPANY_CONTEXT_FALLBACK.signatoryDesignation,
    logoUrl: api?.branding?.logoLightUrl || COMPANY_CONTEXT_FALLBACK.logoUrl,
    documentFooterText:
      api?.branding?.documentFooterText || COMPANY_CONTEXT_FALLBACK.documentFooterText,
    placeholders: api?.placeholders && typeof api.placeholders === 'object' ? api.placeholders : {},
    snapshot: api && typeof api === 'object' ? { ...api, bankAccounts: undefined } : {},
  };
}

export function getCompanyContextSync(): PeCompanyContext {
  return cached ?? COMPANY_CONTEXT_FALLBACK;
}

export function setCompanyContextCache(ctx: PeCompanyContext): void {
  cached = ctx;
}

/** Prefer a proposalView snapshot when reopening an issued proposal. */
export function hydrateCompanyContextFromSnapshot(snapshot: unknown): PeCompanyContext | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const s = snapshot as Record<string, unknown>;
  if (!s.legalName && !(s as any).placeholders) return null;
  const mapped = mapApiCompanyContext(s);
  cached = mapped;
  return mapped;
}

export async function loadCompanyContext(force = false): Promise<PeCompanyContext> {
  if (!force && cached) return cached;
  if (!force && inflight) return inflight;
  inflight = (async () => {
    try {
      const api = await apiFetch<any>('/api/company-details/context', { method: 'GET' });
      const mapped = mapApiCompanyContext(api);
      cached = mapped;
      return mapped;
    } catch {
      cached = COMPANY_CONTEXT_FALLBACK;
      return COMPANY_CONTEXT_FALLBACK;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function accountDetailRows(ctx: PeCompanyContext = getCompanyContextSync()) {
  return [
    { label: 'Name', value: ctx.bankHolderName || ctx.legalName, key: 'account-name' },
    { label: 'Type', value: ctx.bankAccountType, key: 'account-type' },
    { label: 'Bank', value: ctx.bankName, key: 'account-bank' },
    {
      label: 'Account Number',
      value: ctx.bankAccountNumber || '—',
      key: 'account-number',
    },
    { label: 'IFSC Code', value: ctx.bankIfsc, key: 'account-ifsc' },
  ];
}

/** Attach company snapshot onto proposalView for issued-document freeze. */
export function attachCompanyContextToProposalView(
  proposalView: unknown,
  ctx: PeCompanyContext = getCompanyContextSync(),
): Record<string, unknown> {
  const base =
    proposalView && typeof proposalView === 'object' && !Array.isArray(proposalView)
      ? { ...(proposalView as Record<string, unknown>) }
      : {};
  return {
    ...base,
    companyContext: ctx.snapshot?.legalName ? ctx.snapshot : { ...ctx, snapshot: undefined },
  };
}

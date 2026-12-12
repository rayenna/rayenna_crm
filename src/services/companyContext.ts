/**
 * Company Details — resolve effective-dated profile into a flat document context.
 */
import type {
  CompanyAddress,
  CompanyBankAccount,
  CompanyBranding,
  CompanyContact,
  CompanyDocumentDefaults,
  CompanyProfile,
  CompanyRegistration,
  CompanySignatory,
  User,
} from '@prisma/client'
import prisma from '../prisma'
import {
  decryptCompanySecret,
  isCompanyEncryptionConfigured,
  maskAccountNumber,
} from '../utils/companyFieldCrypto'

export type CompanyProfileWithRelations = CompanyProfile & {
  addresses: CompanyAddress[]
  registration: CompanyRegistration | null
  certificates: { id: string; name: string; number: string | null; issuingAuthority: string | null; issueDate: Date | null; expiryDate: Date | null; fileUrl: string | null; status: string }[]
  bankAccounts: CompanyBankAccount[]
  contact: CompanyContact | null
  signatories: CompanySignatory[]
  branding: CompanyBranding | null
  documentDefaults: CompanyDocumentDefaults | null
  updatedBy: Pick<User, 'id' | 'name' | 'email'> | null
}

const profileInclude = {
  addresses: { orderBy: [{ isDefault: 'desc' as const }, { createdAt: 'asc' as const }] },
  registration: true,
  certificates: { orderBy: { name: 'asc' as const } },
  bankAccounts: { orderBy: [{ isDefault: 'desc' as const }, { createdAt: 'asc' as const }] },
  contact: true,
  signatories: { orderBy: { name: 'asc' as const } },
  branding: true,
  documentDefaults: true,
  updatedBy: { select: { id: true, name: true, email: true } },
}

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

/** Pick the profile in force on asOfDate (defaults to today). */
export async function resolveCompanyProfile(
  asOfDate?: Date | null,
): Promise<CompanyProfileWithRelations | null> {
  const asOf = startOfUtcDay(asOfDate ?? new Date())

  const dated = await prisma.companyProfile.findFirst({
    where: {
      effectiveFrom: { lte: asOf },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
    },
    orderBy: { effectiveFrom: 'desc' },
    include: profileInclude,
  })
  if (dated) return dated as CompanyProfileWithRelations

  const current = await prisma.companyProfile.findFirst({
    where: { isCurrent: true },
    include: profileInclude,
  })
  return current as CompanyProfileWithRelations | null
}

export function formatAddressFull(a: CompanyAddress | null | undefined): string {
  if (!a) return ''
  return [a.line1, a.line2, a.line3, a.city, a.district, a.state, a.pin, a.country]
    .map((x) => (x ?? '').trim())
    .filter(Boolean)
    .join(', ')
}

export type CompanyContextBank = {
  id: string
  holderName: string
  accountType: string
  bankName: string
  branchName: string | null
  branchAddress: string | null
  /** Full number for customer-facing docs (proposals). CRM settings UI stays masked. */
  accountNumber: string
  accountNumberMasked: string
  accountNumberLast4: string | null
  ifsc: string | null
  micr: string | null
  swift: string | null
  upiId: string | null
  paymentQrImageUrl: string | null
  isDefault: boolean
  isActive: boolean
}

export type CompanyContext = {
  profileId: string
  effectiveFrom: string
  effectiveTo: string | null
  isCurrent: boolean
  legalName: string
  brandName: string | null
  entityType: string | null
  dateOfIncorporation: string | null
  tagline: string | null
  description: string | null
  gstin: string | null
  cin: string | null
  pan: string | null
  tan: string | null
  udyamNumber: string | null
  mnreEmpanelmentId: string | null
  epfNumber: string | null
  esicNumber: string | null
  professionalTaxNumber: string | null
  registeredAddress: CompanyAddress | null
  registeredAddressFull: string
  defaultAddress: CompanyAddress | null
  defaultAddressFull: string
  addresses: CompanyAddress[]
  bank: CompanyContextBank | null
  banks: CompanyContextBank[]
  contact: CompanyContact | null
  signatory: {
    id: string
    name: string
    designation: string | null
    din: string | null
    signatureImageUrl: string | null
    authorityScope: unknown
  } | null
  signatories: CompanySignatory[]
  branding: CompanyBranding | null
  documentDefaults: CompanyDocumentDefaults | null
  certificates: CompanyProfileWithRelations['certificates']
  updatedBy: { id: string; name: string; email: string } | null
  updatedAt: string
  /** Flat placeholders for templates: company.legal_name, bank.ifsc, signatory.name, … */
  placeholders: Record<string, string>
}

function decryptAccountNumber(ciphertext: string | null | undefined): string {
  if (!ciphertext || !isCompanyEncryptionConfigured()) return ''
  try {
    return decryptCompanySecret(ciphertext)
  } catch {
    return ''
  }
}

function bankToContext(b: CompanyBankAccount): CompanyContextBank {
  const accountNumber = decryptAccountNumber(b.accountNumberCiphertext)
  return {
    id: b.id,
    holderName: b.holderName,
    accountType: b.accountType,
    bankName: b.bankName,
    branchName: b.branchName,
    branchAddress: b.branchAddress,
    accountNumber,
    accountNumberMasked: maskAccountNumber(b.accountNumberLast4),
    accountNumberLast4: b.accountNumberLast4,
    ifsc: b.ifsc,
    micr: b.micr,
    swift: b.swift,
    upiId: b.upiId,
    paymentQrImageUrl: b.paymentQrImageUrl,
    isDefault: b.isDefault,
    isActive: b.isActive,
  }
}

function isoDate(d: Date | null | undefined): string | null {
  if (!d) return null
  return d.toISOString().slice(0, 10)
}

export function buildCompanyContext(profile: CompanyProfileWithRelations): CompanyContext {
  const reg = profile.registration
  const registered =
    profile.addresses.find((a) => a.type === 'REGISTERED') ??
    profile.addresses.find((a) => a.isDefault) ??
    profile.addresses[0] ??
    null
  const defaultAddress =
    profile.addresses.find((a) => a.isDefault) ?? registered ?? profile.addresses[0] ?? null
  const activeBanks = profile.bankAccounts.filter((b) => b.isActive)
  const defaultBank =
    activeBanks.find((b) => b.isDefault) ?? activeBanks[0] ?? profile.bankAccounts[0] ?? null
  const banks = (activeBanks.length ? activeBanks : profile.bankAccounts).map(bankToContext)
  const bank = defaultBank ? bankToContext(defaultBank) : null
  const activeSignatories = profile.signatories.filter((s) => s.isActive)
  const signatory = activeSignatories[0] ?? null
  const contact = profile.contact

  const placeholders: Record<string, string> = {
    'company.legal_name': profile.legalName,
    'company.brand_name': profile.brandName ?? '',
    'company.entity_type': profile.entityType ?? '',
    'company.tagline': profile.tagline ?? '',
    'company.description': profile.description ?? '',
    'company.gstin': reg?.gstin ?? '',
    'company.cin': reg?.cin ?? '',
    'company.pan': reg?.pan ?? '',
    'company.tan': reg?.tan ?? '',
    'company.registered_address_full': formatAddressFull(registered),
    'company.default_address_full': formatAddressFull(defaultAddress),
    'company.phone': contact?.mainPhone ?? '',
    'company.whatsapp': contact?.whatsapp ?? '',
    'company.sales_email': contact?.salesEmail ?? '',
    'company.accounts_email': contact?.accountsEmail ?? '',
    'company.support_email': contact?.supportEmail ?? '',
    'company.website': contact?.website ?? '',
    'company.website_url': contact?.websiteUrl ?? '',
    'bank.holder_name': bank?.holderName ?? '',
    'bank.account_type': bank?.accountType ?? '',
    'bank.bank_name': bank?.bankName ?? '',
    'bank.branch_name': bank?.branchName ?? '',
    'bank.account_number': bank?.accountNumber ?? '',
    'bank.account_number_masked': bank?.accountNumberMasked ?? '',
    'bank.ifsc': bank?.ifsc ?? '',
    'bank.micr': bank?.micr ?? '',
    'bank.swift': bank?.swift ?? '',
    'bank.upi_id': bank?.upiId ?? '',
    'signatory.name': signatory?.name ?? '',
    'signatory.designation': signatory?.designation ?? '',
    'branding.document_footer_text': profile.branding?.documentFooterText ?? '',
    'branding.logo_light': profile.branding?.logoLightUrl ?? '',
    'branding.logo_dark': profile.branding?.logoDarkUrl ?? '',
  }

  return {
    profileId: profile.id,
    effectiveFrom: isoDate(profile.effectiveFrom)!,
    effectiveTo: isoDate(profile.effectiveTo),
    isCurrent: profile.isCurrent,
    legalName: profile.legalName,
    brandName: profile.brandName,
    entityType: profile.entityType,
    dateOfIncorporation: isoDate(profile.dateOfIncorporation),
    tagline: profile.tagline,
    description: profile.description,
    gstin: reg?.gstin ?? null,
    cin: reg?.cin ?? null,
    pan: reg?.pan ?? null,
    tan: reg?.tan ?? null,
    udyamNumber: reg?.udyamNumber ?? null,
    mnreEmpanelmentId: reg?.mnreEmpanelmentId ?? null,
    epfNumber: reg?.epfNumber ?? null,
    esicNumber: reg?.esicNumber ?? null,
    professionalTaxNumber: reg?.professionalTaxNumber ?? null,
    registeredAddress: registered,
    registeredAddressFull: formatAddressFull(registered),
    defaultAddress,
    defaultAddressFull: formatAddressFull(defaultAddress),
    addresses: profile.addresses,
    bank,
    banks,
    contact,
    signatory: signatory
      ? {
          id: signatory.id,
          name: signatory.name,
          designation: signatory.designation,
          din: signatory.din,
          signatureImageUrl: signatory.signatureImageUrl,
          authorityScope: signatory.authorityScope,
        }
      : null,
    signatories: profile.signatories,
    branding: profile.branding,
    documentDefaults: profile.documentDefaults,
    certificates: profile.certificates,
    updatedBy: profile.updatedBy,
    updatedAt: profile.updatedAt.toISOString(),
    placeholders,
  }
}

export async function getCompanyContext(asOfDate?: Date | null): Promise<CompanyContext | null> {
  const profile = await resolveCompanyProfile(asOfDate)
  if (!profile) return null
  return buildCompanyContext(profile)
}

/** Mask bank ciphertext out of a raw profile payload for API responses. */
export function serializeProfileForApi(profile: CompanyProfileWithRelations) {
  return {
    ...profile,
    bankAccounts: profile.bankAccounts.map((b) => ({
      id: b.id,
      companyProfileId: b.companyProfileId,
      holderName: b.holderName,
      accountType: b.accountType,
      bankName: b.bankName,
      branchName: b.branchName,
      branchAddress: b.branchAddress,
      accountNumberMasked: maskAccountNumber(b.accountNumberLast4),
      accountNumberLast4: b.accountNumberLast4,
      hasAccountNumber: Boolean(b.accountNumberCiphertext),
      ifsc: b.ifsc,
      micr: b.micr,
      swift: b.swift,
      upiId: b.upiId,
      paymentQrImageUrl: b.paymentQrImageUrl,
      isDefault: b.isDefault,
      isActive: b.isActive,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    })),
  }
}

export type CertificateExpiryBucket = 30 | 60 | 90

export function certificateExpiryAlerts(
  certificates: { id: string; name: string; expiryDate: Date | null; status: string }[],
  now = new Date(),
): { id: string; name: string; expiryDate: string; daysLeft: number; bucket: CertificateExpiryBucket }[] {
  const today = startOfUtcDay(now)
  const out: { id: string; name: string; expiryDate: string; daysLeft: number; bucket: CertificateExpiryBucket }[] = []
  for (const c of certificates) {
    if (!c.expiryDate || c.status === 'REVOKED' || c.status === 'EXPIRED') continue
    const exp = startOfUtcDay(c.expiryDate)
    const daysLeft = Math.ceil((exp.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
    if (daysLeft < 0 || daysLeft > 90) continue
    const bucket: CertificateExpiryBucket = daysLeft <= 30 ? 30 : daysLeft <= 60 ? 60 : 90
    out.push({
      id: c.id,
      name: c.name,
      expiryDate: isoDate(c.expiryDate)!,
      daysLeft,
      bucket,
    })
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft)
}

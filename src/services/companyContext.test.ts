import { describe, expect, it } from 'vitest'
import {
  buildCompanyContext,
  certificateExpiryAlerts,
  formatAddressFull,
  type CompanyProfileWithRelations,
} from './companyContext'

function baseProfile(
  overrides: Partial<CompanyProfileWithRelations> = {},
): CompanyProfileWithRelations {
  const now = new Date('2026-06-01T00:00:00.000Z')
  return {
    id: 'prof1',
    legalName: 'RAYENNA ENERGY PRIVATE LIMITED',
    brandName: 'Rayenna Energy',
    entityType: 'Private Limited Company',
    dateOfIncorporation: new Date('2024-01-01'),
    tagline: 'The Responsible Energy Company',
    description: 'Solar EPC',
    effectiveFrom: new Date('2024-01-01'),
    effectiveTo: null,
    isCurrent: true,
    updatedById: null,
    createdAt: now,
    updatedAt: now,
    addresses: [
      {
        id: 'a1',
        companyProfileId: 'prof1',
        type: 'REGISTERED',
        line1: '3329/52, Ray Bhawan, NH Bypass',
        line2: 'Thykoodam',
        line3: null,
        city: 'Kochi',
        district: 'Ernakulam',
        state: 'Kerala',
        stateCode: '32',
        pin: '682019',
        country: 'India',
        mapsUrl: null,
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    registration: {
      id: 'r1',
      companyProfileId: 'prof1',
      gstin: '32AANCR8677A1Z6',
      cin: 'U43222KL2024PTC089060',
      pan: 'AANCR8677A',
      tan: 'CHNR05290F',
      udyamNumber: null,
      mnreEmpanelmentId: null,
      epfNumber: null,
      esicNumber: null,
      professionalTaxNumber: null,
      createdAt: now,
      updatedAt: now,
    },
    certificates: [],
    bankAccounts: [
      {
        id: 'b1',
        companyProfileId: 'prof1',
        holderName: 'RAYENNA ENERGY PRIVATE LIMITED',
        accountType: 'CURRENT',
        bankName: 'Axis Bank Limited',
        branchName: null,
        branchAddress: null,
        accountNumberCiphertext: 'opaque',
        accountNumberLast4: '3172',
        ifsc: 'UTIB0000827',
        micr: null,
        swift: null,
        upiId: null,
        paymentQrImageUrl: null,
        isDefault: true,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    contact: {
      id: 'c1',
      companyProfileId: 'prof1',
      mainPhone: '+91 7907 369 304',
      whatsapp: '+91 7907 369 304',
      salesEmail: 'sales@rayenna.energy',
      accountsEmail: null,
      supportEmail: null,
      website: 'www.rayennaenergy.com',
      websiteUrl: 'https://www.rayennaenergy.com',
      socialLinks: null,
      googleReviewUrl: null,
      createdAt: now,
      updatedAt: now,
    },
    signatories: [
      {
        id: 's1',
        companyProfileId: 'prof1',
        name: 'Sales Team',
        designation: 'Sales',
        din: null,
        signatureImageUrl: null,
        authorityScope: ['proposal'],
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    branding: null,
    documentDefaults: null,
    updatedBy: null,
    ...overrides,
  }
}

describe('formatAddressFull', () => {
  it('joins non-empty lines', () => {
    const a = baseProfile().addresses[0]
    expect(formatAddressFull(a)).toContain('Kochi')
    expect(formatAddressFull(a)).toContain('682019')
  })
})

describe('buildCompanyContext', () => {
  it('resolves placeholders including GSTIN and IFSC; decrypts account when possible', () => {
    const ctx = buildCompanyContext(baseProfile())
    expect(ctx.placeholders['company.legal_name']).toBe('RAYENNA ENERGY PRIVATE LIMITED')
    expect(ctx.placeholders['company.gstin']).toBe('32AANCR8677A1Z6')
    expect(ctx.placeholders['bank.ifsc']).toBe('UTIB0000827')
    expect(ctx.placeholders['bank.account_number_masked']).toBe('••••3172')
    expect(ctx.placeholders['signatory.name']).toBe('Sales Team')
    // Invalid ciphertext in fixture → empty full number (no throw, no leak of opaque)
    expect(ctx.bank?.accountNumber).toBe('')
    expect(ctx.placeholders['bank.account_number']).toBe('')
    expect(JSON.stringify(ctx)).not.toContain('opaque')
  })

  it('includes full account number for document context when ciphertext is valid', async () => {
    const { encryptCompanySecret } = await import('../utils/companyFieldCrypto')
    process.env.COMPANY_FIELD_ENCRYPTION_KEY = 'test-company-encryption-key-for-vitest'
    const full = '924020063493172'
    const profile = baseProfile()
    profile.bankAccounts[0].accountNumberCiphertext = encryptCompanySecret(full)
    const ctx = buildCompanyContext(profile)
    expect(ctx.bank?.accountNumber).toBe(full)
    expect(ctx.placeholders['bank.account_number']).toBe(full)
    expect(ctx.bank?.accountNumberMasked).toBe('••••3172')
  })
})

describe('certificateExpiryAlerts', () => {
  it('buckets 30/60/90 day windows', () => {
    const now = new Date('2026-06-01T00:00:00.000Z')
    const alerts = certificateExpiryAlerts(
      [
        { id: '1', name: 'Soon', expiryDate: new Date('2026-06-20'), status: 'ACTIVE' },
        { id: '2', name: 'Mid', expiryDate: new Date('2026-07-15'), status: 'ACTIVE' },
        { id: '3', name: 'Later', expiryDate: new Date('2026-08-20'), status: 'ACTIVE' },
        { id: '4', name: 'Far', expiryDate: new Date('2027-01-01'), status: 'ACTIVE' },
      ],
      now,
    )
    expect(alerts.map((a) => a.bucket)).toEqual([30, 60, 90])
  })
})

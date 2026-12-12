/**
 * Seed Rayenna company master data (non-sensitive only).
 * Does NOT set bank account numbers — enter those via Admin UI.
 *
 * Run: npx ts-node prisma/seed-company.ts
 */
import { PrismaClient, CompanyAddressType, CompanyBankAccountType } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  const existing = await prisma.companyProfile.findFirst({ where: { isCurrent: true } })
  if (existing) {
    console.log('Current CompanyProfile already exists:', existing.id, existing.legalName)
    return
  }

  const profile = await prisma.companyProfile.create({
    data: {
      legalName: 'RAYENNA ENERGY PRIVATE LIMITED',
      brandName: 'Rayenna Energy',
      entityType: 'Private Limited Company',
      dateOfIncorporation: new Date('2024-01-01'),
      tagline: 'The Responsible Energy Company',
      description:
        'Rayenna Energy Private Limited is a solar EPC company based in Kochi, Kerala, delivering responsible rooftop and commercial solar solutions.',
      effectiveFrom: new Date('2024-01-01'),
      isCurrent: true,
      addresses: {
        create: {
          type: CompanyAddressType.REGISTERED,
          line1: '3329/52, Ray Bhawan, NH Bypass',
          line2: 'Thykoodam',
          city: 'Kochi',
          district: 'Ernakulam',
          state: 'Kerala',
          stateCode: '32',
          pin: '682019',
          country: 'India',
          isDefault: true,
        },
      },
      registration: {
        create: {
          gstin: '32AANCR8677A1Z6',
          cin: 'U43222KL2024PTC089060',
          pan: 'AANCR8677A',
          tan: 'CHNR05290F',
        },
      },
      bankAccounts: {
        create: {
          holderName: 'RAYENNA ENERGY PRIVATE LIMITED',
          accountType: CompanyBankAccountType.CURRENT,
          bankName: 'Axis Bank Limited',
          ifsc: 'UTIB0000827',
          // accountNumberCiphertext intentionally omitted — Admin enters via UI
          isDefault: true,
          isActive: true,
        },
      },
      contact: {
        create: {
          mainPhone: '+91 7907 369 304',
          whatsapp: '+91 7907 369 304',
          salesEmail: 'sales@rayenna.energy',
          supportEmail: 'support@rayennaenergy.com',
          website: 'www.rayennaenergy.com',
          websiteUrl: 'https://www.rayennaenergy.com',
        },
      },
      signatories: {
        create: {
          name: 'Sales Team',
          designation: 'Sales',
          authorityScope: ['proposal', 'quote'],
          isActive: true,
        },
      },
      branding: {
        create: {
          logoLightUrl: '/rayenna_logo.jpg',
          logoDarkUrl: '/brand-kit/rayenna_logo_official.jpg',
          documentFooterText: 'Rayenna Energy Private Limited · Confidential',
        },
      },
      documentDefaults: {
        create: {
          proposalPrefix: 'RE/PROP',
          quotePrefix: 'RE/QT',
          invoicePrefix: 'RE/INV',
          financialYearStart: 4,
          currency: 'INR',
          defaultGstRates: { goods: 18, services: 18 },
          quoteValidityDays: 30,
          paymentTerms: 'As per proposal payment schedule.',
          warrantyText: 'As per manufacturer and Rayenna workmanship warranties stated in the proposal.',
          disclaimerText: 'Rayenna Energy will not be responsible for delays caused by statutory approvals or third-party agencies.',
        },
      },
    },
  })

  console.log('Seeded CompanyProfile:', profile.id, profile.legalName)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

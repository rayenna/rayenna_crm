-- Company Details master data (CRM + Proposal Engine source of truth)
-- Reverse: DROP TABLE company_document_defaults, company_brandings, company_signatories,
--   company_contacts, company_bank_accounts, company_certificates, company_registrations,
--   company_addresses, company_profiles; DROP TYPE CompanyBankAccountType, CompanyCertificateStatus, CompanyAddressType;

CREATE TYPE "CompanyAddressType" AS ENUM ('REGISTERED', 'BRANCH', 'WAREHOUSE', 'SITE_OFFICE');
CREATE TYPE "CompanyCertificateStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED', 'PENDING');
CREATE TYPE "CompanyBankAccountType" AS ENUM ('CURRENT', 'SAVINGS', 'OTHER');

CREATE TABLE "company_profiles" (
    "id" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "brandName" TEXT,
    "entityType" TEXT,
    "dateOfIncorporation" DATE,
    "tagline" TEXT,
    "description" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_addresses" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "type" "CompanyAddressType" NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "line3" TEXT,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "state" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'India',
    "mapsUrl" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_addresses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_registrations" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "gstin" TEXT,
    "cin" TEXT,
    "pan" TEXT,
    "tan" TEXT,
    "udyamNumber" TEXT,
    "mnreEmpanelmentId" TEXT,
    "epfNumber" TEXT,
    "esicNumber" TEXT,
    "professionalTaxNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_registrations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_certificates" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "number" TEXT,
    "issuingAuthority" TEXT,
    "issueDate" DATE,
    "expiryDate" DATE,
    "fileUrl" TEXT,
    "status" "CompanyCertificateStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_certificates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_bank_accounts" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "holderName" TEXT NOT NULL,
    "accountType" "CompanyBankAccountType" NOT NULL DEFAULT 'CURRENT',
    "bankName" TEXT NOT NULL,
    "branchName" TEXT,
    "branchAddress" TEXT,
    "accountNumberCiphertext" TEXT,
    "accountNumberLast4" TEXT,
    "ifsc" TEXT,
    "micr" TEXT,
    "swift" TEXT,
    "upiId" TEXT,
    "paymentQrImageUrl" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_bank_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_contacts" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "mainPhone" TEXT,
    "whatsapp" TEXT,
    "salesEmail" TEXT,
    "accountsEmail" TEXT,
    "supportEmail" TEXT,
    "website" TEXT,
    "websiteUrl" TEXT,
    "socialLinks" JSONB,
    "googleReviewUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_contacts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_signatories" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "designation" TEXT,
    "din" TEXT,
    "signatureImageUrl" TEXT,
    "authorityScope" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_signatories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_brandings" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "logoLightUrl" TEXT,
    "logoDarkUrl" TEXT,
    "logoSquareUrl" TEXT,
    "faviconUrl" TEXT,
    "letterheadHeaderUrl" TEXT,
    "letterheadFooterUrl" TEXT,
    "brandColors" JSONB,
    "fonts" JSONB,
    "documentFooterText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_brandings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_document_defaults" (
    "id" TEXT NOT NULL,
    "companyProfileId" TEXT NOT NULL,
    "proposalPrefix" TEXT,
    "proposalSequence" INTEGER NOT NULL DEFAULT 1,
    "quotePrefix" TEXT,
    "quoteSequence" INTEGER NOT NULL DEFAULT 1,
    "invoicePrefix" TEXT,
    "invoiceSequence" INTEGER NOT NULL DEFAULT 1,
    "financialYearStart" INTEGER NOT NULL DEFAULT 4,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "hsnSacCodes" JSONB,
    "defaultGstRates" JSONB,
    "quoteValidityDays" INTEGER NOT NULL DEFAULT 30,
    "paymentTerms" TEXT,
    "warrantyText" TEXT,
    "standardTerms" TEXT,
    "disclaimerText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_document_defaults_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "company_profiles_isCurrent_idx" ON "company_profiles"("isCurrent");
CREATE INDEX "company_profiles_effectiveFrom_idx" ON "company_profiles"("effectiveFrom");
CREATE INDEX "company_addresses_companyProfileId_idx" ON "company_addresses"("companyProfileId");
CREATE UNIQUE INDEX "company_registrations_companyProfileId_key" ON "company_registrations"("companyProfileId");
CREATE INDEX "company_certificates_companyProfileId_idx" ON "company_certificates"("companyProfileId");
CREATE INDEX "company_certificates_expiryDate_idx" ON "company_certificates"("expiryDate");
CREATE INDEX "company_bank_accounts_companyProfileId_idx" ON "company_bank_accounts"("companyProfileId");
CREATE UNIQUE INDEX "company_contacts_companyProfileId_key" ON "company_contacts"("companyProfileId");
CREATE INDEX "company_signatories_companyProfileId_idx" ON "company_signatories"("companyProfileId");
CREATE UNIQUE INDEX "company_brandings_companyProfileId_key" ON "company_brandings"("companyProfileId");
CREATE UNIQUE INDEX "company_document_defaults_companyProfileId_key" ON "company_document_defaults"("companyProfileId");

ALTER TABLE "company_profiles" ADD CONSTRAINT "company_profiles_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "company_addresses" ADD CONSTRAINT "company_addresses_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_registrations" ADD CONSTRAINT "company_registrations_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_certificates" ADD CONSTRAINT "company_certificates_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_bank_accounts" ADD CONSTRAINT "company_bank_accounts_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_contacts" ADD CONSTRAINT "company_contacts_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_signatories" ADD CONSTRAINT "company_signatories_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_brandings" ADD CONSTRAINT "company_brandings_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_document_defaults" ADD CONSTRAINT "company_document_defaults_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "company_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

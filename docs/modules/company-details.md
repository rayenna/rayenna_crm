# Company Details module

Single source of truth for Rayenna Energy company master data used by CRM and Proposal Engine.

## Access

| Action | Roles |
|--------|--------|
| View `/settings/company` and `GET /api/company-details*` | All staff |
| Edit / bank reveal | **Admin only** (API + UI) |

Nav: profile dropdown → **Company Details** (above Change Password). Route: `/settings/company`.

## Data model (Prisma)

| Model | Table | Purpose |
|-------|--------|---------|
| `CompanyProfile` | `company_profiles` | Effective-dated identity (`effectiveFrom` / `effectiveTo` / `isCurrent`) |
| `CompanyAddress` | `company_addresses` | REGISTERED / BRANCH / WAREHOUSE / SITE_OFFICE |
| `CompanyRegistration` | `company_registrations` | GSTIN, CIN, PAN, TAN, … |
| `CompanyCertificate` | `company_certificates` | Certs + expiry (Zenith 30/60/90 alerts) |
| `CompanyBankAccount` | `company_bank_accounts` | Bank meta; **account number encrypted** (`accountNumberCiphertext` + `accountNumberLast4`) |
| `CompanyContact` | `company_contacts` | Phone / email / web |
| `CompanySignatory` | `company_signatories` | Signers + authority scope |
| `CompanyBranding` | `company_brandings` | Logos / footer text |
| `CompanyDocumentDefaults` | `company_document_defaults` | Prefixes, FY start, terms |

Seed (non-sensitive): `npm run prisma:seed:company` — **never** seeds bank account numbers.

Env (CRM API / Render): `COMPANY_FIELD_ENCRYPTION_KEY` — AES-256-GCM material (e.g. `openssl rand -base64 32`).

## `getCompanyContext(asOfDate?)`

Server: [`src/services/companyContext.ts`](../../src/services/companyContext.ts).

- Resolves the profile in force on `asOfDate` (else current).
- Returns default address, default bank (**masked**), active signatory, branding, and a flat `placeholders` map.

API:

- `GET /api/company-details/context?asOf=YYYY-MM-DD`
- `GET /api/company-details/certificate-alerts`
- `POST /api/company-details/upload` (Admin) — multipart `file` + `purpose` (`branding` | `signature` | `certificate` | `bank-qr`); stores in Cloudinary folder `rayenna_crm/company/{purpose}` (same Cloudinary account as CRM documents). Returns `{ url, publicId, … }`. UI fields (logos, signature, cert file, payment QR) support Upload / View / Download / Clear.

### Placeholder keys

| Key | Example |
|-----|---------|
| `company.legal_name` | RAYENNA ENERGY PRIVATE LIMITED |
| `company.gstin` | 32AANCR8677A1Z6 |
| `company.registered_address_full` | full registered address |
| `company.phone` / `company.sales_email` / `company.website` | contact |
| `bank.bank_name` / `bank.ifsc` / `bank.account_number` | default bank (full number for proposals) |
| `bank.account_number_masked` | CRM UI / audit display only |
| `signatory.name` / `signatory.designation` | first active signatory |
| `branding.logo_light` / `branding.document_footer_text` | branding |

### Adding a new placeholder

1. Add the field to the Prisma model + migration if needed.
2. Map it in `buildCompanyContext()` → `placeholders['your.key']`.
3. Consume via `ctx.placeholders['your.key']` (CRM) or PE `getCompanyContextSync()` / `accountDetailRows()`.
4. Document the key in this table.

## Proposal Engine

PE loads context with [`proposal-engine/frontend/src/lib/companyContext.ts`](../../proposal-engine/frontend/src/lib/companyContext.ts) (`loadCompanyContext` on proposal preview).

Injection points (no Mustache engine — React preview + DOCX/PPT builders):

- Closing note → `closingNoteModel` in `proposalCopy.ts`
- Account block → `AccountDetailsBlock` + `exportDocx` / `exportPpt`
- Cover / contact strip / site-plan letterhead

On proposal save, `attachCompanyContextToProposalView` stores a **snapshot** under `proposalView.companyContext` so issued docs keep as-of values.

### Adding a new document type that needs company data

1. Ensure the document save path calls `attachCompanyContextToProposalView` (or stores `getCompanyContext()` on the server).
2. At render/export time, prefer the **snapshot** on the document; if missing, call `loadCompanyContext()` / `GET /context`.
3. Do **not** hardcode legal name, GSTIN, bank, or phone in source.
4. Never put bank account numbers in fixtures, seeds, or tests.

## Audit

Admin bank **reveal** and company mutations write `SecurityAuditLog` actions such as:

- `company_identity_updated` / `company_identity_versioned`
- `company_bank_accounts_updated` / `company_bank_account_revealed`
- `company_asset_uploaded`
- `company_registration_updated`, …

## Tests

- `src/utils/companyValidators.test.ts`
- `src/utils/companyFieldCrypto.test.ts`
- `src/services/companyContext.test.ts`
- `proposal-engine/frontend/src/lib/companyContext.test.ts`

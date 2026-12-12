import { Router, Request, Response } from 'express'
import { param, query, validationResult } from 'express-validator'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { v2 as cloudinary } from 'cloudinary'
import {
  CompanyAddressType,
  CompanyBankAccountType,
  CompanyCertificateStatus,
  UserRole,
} from '@prisma/client'
import prisma from '../prisma'
import { authenticate, authorize } from '../middleware/auth'
import { logSecurityAudit } from '../utils/auditLogger'
import { sendErrorResponse } from '../utils/publicApiError'
import {
  certificateExpiryAlerts,
  getCompanyContext,
  resolveCompanyProfile,
  serializeProfileForApi,
} from '../services/companyContext'
import {
  accountNumberLast4,
  decryptCompanySecret,
  encryptCompanySecret,
  isCompanyEncryptionConfigured,
  CompanyCryptoError,
} from '../utils/companyFieldCrypto'
import {
  normalizeIdentifier,
  validateAccountNumber,
  validateCin,
  validateEmail,
  validateGstin,
  validateIfsc,
  validatePan,
  validatePhone,
  validatePin,
  validateStateCode,
  validateTan,
} from '../utils/companyValidators'

const router = Router()

const ALL_STAFF = [
  UserRole.ADMIN,
  UserRole.SALES,
  UserRole.OPERATIONS,
  UserRole.FINANCE,
  UserRole.MANAGEMENT,
]

function badRequest(res: Response, errors: { msg: string; path?: string }[]) {
  return res.status(400).json({ errors })
}

async function loadCurrentOr404(res: Response) {
  const profile = await resolveCompanyProfile()
  if (!profile) {
    res.status(404).json({ error: 'Company profile not found. Run prisma:seed:company.' })
    return null
  }
  return profile
}

const useCloudinary = !!(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
)

if (useCloudinary) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    force_version: false,
  })
}

const companyUploadsDir = path.join(process.cwd(), 'uploads', 'company')
if (!fs.existsSync(companyUploadsDir)) {
  fs.mkdirSync(companyUploadsDir, { recursive: true })
}

const companyUpload = multer({
  storage: useCloudinary
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (_req, _file, cb) => cb(null, companyUploadsDir),
        filename: (_req, file, cb) => {
          const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`
          cb(null, `company-${unique}${path.extname(file.originalname)}`)
        },
      }),
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE || String(10 * 1024 * 1024), 10) },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/jpg',
      'image/gif',
      'image/webp',
      'image/svg+xml',
      'image/x-icon',
      'image/vnd.microsoft.icon',
      'application/pdf',
    ]
    if (allowed.includes(file.mimetype)) cb(null, true)
    else cb(new Error(`Invalid file type: ${file.mimetype}. Use images or PDF.`))
  },
})

const UPLOAD_PURPOSES = new Set(['branding', 'signature', 'certificate', 'bank-qr'])

/** POST /api/company-details/upload — Admin; Cloudinary (or local fallback). */
router.post(
  '/upload',
  authenticate,
  authorize(UserRole.ADMIN),
  (req, res, next) => {
    companyUpload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Upload failed'
        return res.status(400).json({ error: message })
      }
      next()
    })
  },
  async (req: Request, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No file uploaded' })
      const purpose = String(req.body?.purpose || 'branding')
      if (!UPLOAD_PURPOSES.has(purpose)) {
        return res.status(400).json({ error: `Invalid purpose. Use: ${[...UPLOAD_PURPOSES].join(', ')}` })
      }

      const mime = req.file.mimetype || 'application/octet-stream'
      const resourceType: 'image' | 'raw' = mime.startsWith('image/') ? 'image' : 'raw'
      let url: string
      let publicId: string | null = null
      let format: string | null = null
      let bytes = req.file.size || 0

      if (useCloudinary) {
        if (!req.file.buffer) return res.status(400).json({ error: 'File buffer not available' })
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`
        const uploadResult = await new Promise<any>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              folder: `rayenna_crm/company/${purpose}`,
              public_id: `${purpose}-${unique}`,
              resource_type: resourceType,
            },
            (error, result) => {
              if (error) reject(error)
              else resolve(result)
            },
          )
          stream.end(req.file!.buffer)
        })
        url = uploadResult.secure_url || uploadResult.url
        publicId = uploadResult.public_id ?? null
        format = typeof uploadResult.format === 'string' ? uploadResult.format : null
        bytes = uploadResult.bytes || bytes
      } else {
        const filename = req.file.filename || path.basename(req.file.path)
        url = `/uploads/company/${filename}`
      }

      logSecurityAudit({
        userId: req.user!.id,
        role: req.user!.role,
        actionType: 'company_asset_uploaded',
        entityType: 'CompanyAsset',
        entityId: publicId,
        summary: `Uploaded company ${purpose} asset (${req.file.originalname})`,
        req,
      })

      res.status(201).json({
        url,
        publicId,
        resourceType,
        format,
        bytes,
        originalName: req.file.originalname,
        purpose,
        storage: useCloudinary ? 'cloudinary' : 'local',
      })
    } catch (error) {
      sendErrorResponse(res, 500, error)
    }
  },
)

/** GET /api/company-details — full current profile (bank masked). */
router.get('/', authenticate, authorize(...ALL_STAFF), async (_req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    res.json({
      ...serializeProfileForApi(profile),
      encryptionConfigured: isCompanyEncryptionConfigured(),
    })
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** GET /api/company-details/context?asOf=YYYY-MM-DD */
router.get(
  '/context',
  authenticate,
  authorize(...ALL_STAFF),
  [query('asOf').optional().isISO8601()],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req)
      if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() })
      const asOf = typeof req.query.asOf === 'string' ? new Date(req.query.asOf) : undefined
      const ctx = await getCompanyContext(asOf)
      if (!ctx) return res.status(404).json({ error: 'Company profile not found' })
      res.json(ctx)
    } catch (error) {
      sendErrorResponse(res, 500, error)
    }
  },
)

/** GET /api/company-details/history */
router.get('/history', authenticate, authorize(...ALL_STAFF), async (_req, res) => {
  try {
    const rows = await prisma.companyProfile.findMany({
      orderBy: { effectiveFrom: 'desc' },
      select: {
        id: true,
        legalName: true,
        brandName: true,
        effectiveFrom: true,
        effectiveTo: true,
        isCurrent: true,
        updatedAt: true,
        updatedBy: { select: { id: true, name: true, email: true } },
      },
    })
    res.json(rows)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** GET /api/company-details/certificate-alerts */
router.get('/certificate-alerts', authenticate, authorize(...ALL_STAFF), async (_req, res) => {
  try {
    const profile = await resolveCompanyProfile()
    if (!profile) return res.json([])
    res.json(certificateExpiryAlerts(profile.certificates))
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** PATCH /api/company-details/identity — Admin; optional new version when bumpVersion */
router.patch(
  '/identity',
  authenticate,
  authorize(UserRole.ADMIN),
  async (req, res) => {
    try {
      const profile = await loadCurrentOr404(res)
      if (!profile) return
      const {
        legalName,
        brandName,
        entityType,
        dateOfIncorporation,
        tagline,
        description,
        bumpVersion,
        effectiveFrom,
      } = req.body ?? {}

      if (!legalName || typeof legalName !== 'string' || !legalName.trim()) {
        return badRequest(res, [{ msg: 'legalName is required', path: 'legalName' }])
      }

      const userId = req.user!.id
      const data = {
        legalName: String(legalName).trim(),
        brandName: brandName != null ? String(brandName).trim() : null,
        entityType: entityType != null ? String(entityType).trim() : null,
        dateOfIncorporation: dateOfIncorporation ? new Date(dateOfIncorporation) : null,
        tagline: tagline != null ? String(tagline).trim() : null,
        description: description != null ? String(description).trim() : null,
        updatedById: userId,
      }

      if (bumpVersion) {
        const from = effectiveFrom ? new Date(effectiveFrom) : new Date()
        const archived = await prisma.$transaction(async (tx) => {
          await tx.companyProfile.update({
            where: { id: profile.id },
            data: { isCurrent: false, effectiveTo: from, updatedById: userId },
          })
          const created = await tx.companyProfile.create({
            data: {
              ...data,
              effectiveFrom: from,
              isCurrent: true,
            },
          })
          // Move children to the new current profile
          await Promise.all([
            tx.companyAddress.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companyRegistration.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companyCertificate.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companyBankAccount.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companyContact.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companySignatory.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companyBranding.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
            tx.companyDocumentDefaults.updateMany({ where: { companyProfileId: profile.id }, data: { companyProfileId: created.id } }),
          ])
          return created
        })
        logSecurityAudit({
          userId,
          role: req.user!.role,
          actionType: 'company_identity_versioned',
          entityType: 'CompanyProfile',
          entityId: archived.id,
          summary: 'Created new company identity version',
          req,
        })
      } else {
        await prisma.companyProfile.update({ where: { id: profile.id }, data })
        logSecurityAudit({
          userId,
          role: req.user!.role,
          actionType: 'company_identity_updated',
          entityType: 'CompanyProfile',
          entityId: profile.id,
          summary: 'Updated company identity',
          req,
        })
      }

      const next = await resolveCompanyProfile()
      res.json(serializeProfileForApi(next!))
    } catch (error) {
      sendErrorResponse(res, 500, error)
    }
  },
)

/** PUT /api/company-details/registration */
router.put('/registration', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const bodyData = req.body ?? {}
    const pan = validatePan(bodyData.pan)
    const tan = validateTan(bodyData.tan)
    const cin = validateCin(bodyData.cin)
    const stateCode =
      profile.addresses.find((a) => a.type === 'REGISTERED')?.stateCode ??
      profile.addresses.find((a) => a.isDefault)?.stateCode
    const gstin = validateGstin(bodyData.gstin, {
      stateCode,
      pan: pan.ok ? pan.value : bodyData.pan,
    })
    const fieldErrors = [pan, tan, cin, gstin].filter((x) => !x.ok) as { ok: false; error: string }[]
    if (fieldErrors.length) {
      return badRequest(
        res,
        fieldErrors.map((e) => ({ msg: e.error })),
      )
    }

    const data = {
      gstin: gstin.ok ? gstin.value || null : null,
      cin: cin.ok ? cin.value || null : null,
      pan: pan.ok ? pan.value || null : null,
      tan: tan.ok ? tan.value || null : null,
      udyamNumber: bodyData.udyamNumber ? normalizeIdentifier(bodyData.udyamNumber) : null,
      mnreEmpanelmentId: bodyData.mnreEmpanelmentId ? String(bodyData.mnreEmpanelmentId).trim() : null,
      epfNumber: bodyData.epfNumber ? String(bodyData.epfNumber).trim() : null,
      esicNumber: bodyData.esicNumber ? String(bodyData.esicNumber).trim() : null,
      professionalTaxNumber: bodyData.professionalTaxNumber
        ? String(bodyData.professionalTaxNumber).trim()
        : null,
    }

    const row = await prisma.companyRegistration.upsert({
      where: { companyProfileId: profile.id },
      create: { companyProfileId: profile.id, ...data },
      update: data,
    })
    await prisma.companyProfile.update({
      where: { id: profile.id },
      data: { updatedById: req.user!.id },
    })
    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_registration_updated',
      entityType: 'CompanyRegistration',
      entityId: row.id,
      summary: 'Updated company registration identifiers',
      req,
    })
    res.json(row)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** PUT /api/company-details/contact */
router.put('/contact', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const b = req.body ?? {}
    const checks = [
      validatePhone(b.mainPhone),
      validatePhone(b.whatsapp),
      validateEmail(b.salesEmail),
      validateEmail(b.accountsEmail),
      validateEmail(b.supportEmail),
    ]
    const bad = checks.filter((c) => !c.ok) as { ok: false; error: string }[]
    if (bad.length) return badRequest(res, bad.map((e) => ({ msg: e.error })))

    const data = {
      mainPhone: b.mainPhone ? String(b.mainPhone).trim() : null,
      whatsapp: b.whatsapp ? String(b.whatsapp).trim() : null,
      salesEmail: b.salesEmail ? String(b.salesEmail).trim().toLowerCase() : null,
      accountsEmail: b.accountsEmail ? String(b.accountsEmail).trim().toLowerCase() : null,
      supportEmail: b.supportEmail ? String(b.supportEmail).trim().toLowerCase() : null,
      website: b.website ? String(b.website).trim() : null,
      websiteUrl: b.websiteUrl ? String(b.websiteUrl).trim() : null,
      socialLinks: b.socialLinks ?? null,
      googleReviewUrl: b.googleReviewUrl ? String(b.googleReviewUrl).trim() : null,
    }
    const row = await prisma.companyContact.upsert({
      where: { companyProfileId: profile.id },
      create: { companyProfileId: profile.id, ...data },
      update: data,
    })
    await prisma.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_contact_updated',
      entityType: 'CompanyContact',
      entityId: row.id,
      summary: 'Updated company contacts',
      req,
    })
    res.json(row)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** PUT addresses — replace all */
router.put('/addresses', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const list = Array.isArray(req.body?.addresses) ? req.body.addresses : null
    if (!list) return badRequest(res, [{ msg: 'addresses array is required' }])

    for (const a of list) {
      const pin = validatePin(a.pin, true)
      const sc = validateStateCode(a.stateCode, true)
      if (!pin.ok) return badRequest(res, [{ msg: pin.error, path: 'pin' }])
      if (!sc.ok) return badRequest(res, [{ msg: sc.error, path: 'stateCode' }])
      if (!a.line1 || !a.city || !a.state) {
        return badRequest(res, [{ msg: 'line1, city, and state are required' }])
      }
      if (!Object.values(CompanyAddressType).includes(a.type)) {
        return badRequest(res, [{ msg: 'Invalid address type' }])
      }
    }

    const rows = await prisma.$transaction(async (tx) => {
      await tx.companyAddress.deleteMany({ where: { companyProfileId: profile.id } })
      const created = []
      for (const a of list) {
        created.push(
          await tx.companyAddress.create({
            data: {
              companyProfileId: profile.id,
              type: a.type,
              line1: String(a.line1).trim(),
              line2: a.line2 ? String(a.line2).trim() : null,
              line3: a.line3 ? String(a.line3).trim() : null,
              city: String(a.city).trim(),
              district: a.district ? String(a.district).trim() : null,
              state: String(a.state).trim(),
              stateCode: validateStateCode(a.stateCode, true).ok
                ? (validateStateCode(a.stateCode, true) as { ok: true; value: string }).value
                : String(a.stateCode),
              pin: String(a.pin).trim(),
              country: a.country ? String(a.country).trim() : 'India',
              mapsUrl: a.mapsUrl ? String(a.mapsUrl).trim() : null,
              isDefault: Boolean(a.isDefault),
            },
          }),
        )
      }
      await tx.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
      return created
    })

    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_addresses_updated',
      entityType: 'CompanyAddress',
      entityId: profile.id,
      summary: `Updated ${rows.length} company address(es)`,
      req,
    })
    res.json(rows)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** PUT /branding */
router.put('/branding', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const b = req.body ?? {}
    const data = {
      logoLightUrl: b.logoLightUrl ? String(b.logoLightUrl).trim() : null,
      logoDarkUrl: b.logoDarkUrl ? String(b.logoDarkUrl).trim() : null,
      logoSquareUrl: b.logoSquareUrl ? String(b.logoSquareUrl).trim() : null,
      faviconUrl: b.faviconUrl ? String(b.faviconUrl).trim() : null,
      letterheadHeaderUrl: b.letterheadHeaderUrl ? String(b.letterheadHeaderUrl).trim() : null,
      letterheadFooterUrl: b.letterheadFooterUrl ? String(b.letterheadFooterUrl).trim() : null,
      brandColors: b.brandColors ?? null,
      fonts: b.fonts ?? null,
      documentFooterText: b.documentFooterText ? String(b.documentFooterText).trim() : null,
    }
    const row = await prisma.companyBranding.upsert({
      where: { companyProfileId: profile.id },
      create: { companyProfileId: profile.id, ...data },
      update: data,
    })
    await prisma.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_branding_updated',
      entityType: 'CompanyBranding',
      entityId: row.id,
      summary: 'Updated company branding',
      req,
    })
    res.json(row)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** PUT /document-defaults */
router.put('/document-defaults', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const b = req.body ?? {}
    const data = {
      proposalPrefix: b.proposalPrefix != null ? String(b.proposalPrefix).trim() : null,
      proposalSequence: Number.isFinite(Number(b.proposalSequence)) ? Number(b.proposalSequence) : 1,
      quotePrefix: b.quotePrefix != null ? String(b.quotePrefix).trim() : null,
      quoteSequence: Number.isFinite(Number(b.quoteSequence)) ? Number(b.quoteSequence) : 1,
      invoicePrefix: b.invoicePrefix != null ? String(b.invoicePrefix).trim() : null,
      invoiceSequence: Number.isFinite(Number(b.invoiceSequence)) ? Number(b.invoiceSequence) : 1,
      financialYearStart: Number.isFinite(Number(b.financialYearStart)) ? Number(b.financialYearStart) : 4,
      currency: b.currency ? String(b.currency).trim() : 'INR',
      hsnSacCodes: b.hsnSacCodes ?? null,
      defaultGstRates: b.defaultGstRates ?? null,
      quoteValidityDays: Number.isFinite(Number(b.quoteValidityDays)) ? Number(b.quoteValidityDays) : 30,
      paymentTerms: b.paymentTerms != null ? String(b.paymentTerms) : null,
      warrantyText: b.warrantyText != null ? String(b.warrantyText) : null,
      standardTerms: b.standardTerms != null ? String(b.standardTerms) : null,
      disclaimerText: b.disclaimerText != null ? String(b.disclaimerText) : null,
    }
    const row = await prisma.companyDocumentDefaults.upsert({
      where: { companyProfileId: profile.id },
      create: { companyProfileId: profile.id, ...data },
      update: data,
    })
    await prisma.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_document_defaults_updated',
      entityType: 'CompanyDocumentDefaults',
      entityId: row.id,
      summary: 'Updated document defaults',
      req,
    })
    res.json(row)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** Certificates CRUD */
router.put('/certificates', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const list = Array.isArray(req.body?.certificates) ? req.body.certificates : null
    if (!list) return badRequest(res, [{ msg: 'certificates array is required' }])

    const rows = await prisma.$transaction(async (tx) => {
      await tx.companyCertificate.deleteMany({ where: { companyProfileId: profile.id } })
      const created = []
      for (const c of list) {
        if (!c.name) return null
        created.push(
          await tx.companyCertificate.create({
            data: {
              companyProfileId: profile.id,
              name: String(c.name).trim(),
              number: c.number ? String(c.number).trim() : null,
              issuingAuthority: c.issuingAuthority ? String(c.issuingAuthority).trim() : null,
              issueDate: c.issueDate ? new Date(c.issueDate) : null,
              expiryDate: c.expiryDate ? new Date(c.expiryDate) : null,
              fileUrl: c.fileUrl ? String(c.fileUrl).trim() : null,
              status: Object.values(CompanyCertificateStatus).includes(c.status)
                ? c.status
                : CompanyCertificateStatus.ACTIVE,
            },
          }),
        )
      }
      await tx.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
      return created
    })
    if (rows === null) return badRequest(res, [{ msg: 'Each certificate needs a name' }])

    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_certificates_updated',
      entityType: 'CompanyCertificate',
      entityId: profile.id,
      summary: `Updated ${rows.length} certificate(s)`,
      req,
    })
    res.json(rows)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** Signatories replace */
router.put('/signatories', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const list = Array.isArray(req.body?.signatories) ? req.body.signatories : null
    if (!list) return badRequest(res, [{ msg: 'signatories array is required' }])

    const rows = await prisma.$transaction(async (tx) => {
      await tx.companySignatory.deleteMany({ where: { companyProfileId: profile.id } })
      const created = []
      for (const s of list) {
        if (!s.name) return null
        created.push(
          await tx.companySignatory.create({
            data: {
              companyProfileId: profile.id,
              name: String(s.name).trim(),
              designation: s.designation ? String(s.designation).trim() : null,
              din: s.din ? normalizeIdentifier(s.din) : null,
              signatureImageUrl: s.signatureImageUrl ? String(s.signatureImageUrl).trim() : null,
              authorityScope: s.authorityScope ?? null,
              isActive: s.isActive !== false,
            },
          }),
        )
      }
      await tx.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
      return created
    })
    if (rows === null) return badRequest(res, [{ msg: 'Each signatory needs a name' }])

    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_signatories_updated',
      entityType: 'CompanySignatory',
      entityId: profile.id,
      summary: `Updated ${rows.length} signatory(ies)`,
      req,
    })
    res.json(rows)
  } catch (error) {
    sendErrorResponse(res, 500, error)
  }
})

/** Bank accounts replace (account numbers encrypted; blank keeps existing ciphertext when id matched) */
router.put('/bank-accounts', authenticate, authorize(UserRole.ADMIN), async (req, res) => {
  try {
    const profile = await loadCurrentOr404(res)
    if (!profile) return
    const list = Array.isArray(req.body?.bankAccounts) ? req.body.bankAccounts : null
    if (!list) return badRequest(res, [{ msg: 'bankAccounts array is required' }])

    for (const b of list) {
      if (!b.holderName || !b.bankName) {
        return badRequest(res, [{ msg: 'holderName and bankName are required' }])
      }
      const ifsc = validateIfsc(b.ifsc)
      if (!ifsc.ok) return badRequest(res, [{ msg: ifsc.error, path: 'ifsc' }])
      if (b.accountNumber) {
        const acc = validateAccountNumber(b.accountNumber, true)
        if (!acc.ok) return badRequest(res, [{ msg: acc.error, path: 'accountNumber' }])
        if (!isCompanyEncryptionConfigured()) {
          return res.status(503).json({
            error: 'COMPANY_FIELD_ENCRYPTION_KEY is not configured; cannot store account numbers',
          })
        }
      }
    }

    const existingById = new Map(profile.bankAccounts.map((b) => [b.id, b]))

    const rows = await prisma.$transaction(async (tx) => {
      await tx.companyBankAccount.deleteMany({ where: { companyProfileId: profile.id } })
      const created = []
      for (const b of list) {
        let ciphertext: string | null = null
        let last4: string | null = null
        if (b.accountNumber) {
          const acc = validateAccountNumber(b.accountNumber, true)
          if (!acc.ok) throw new Error(acc.error)
          ciphertext = encryptCompanySecret(acc.value)
          last4 = accountNumberLast4(acc.value)
        } else if (b.id && existingById.has(b.id)) {
          const prev = existingById.get(b.id)!
          ciphertext = prev.accountNumberCiphertext
          last4 = prev.accountNumberLast4
        }

        created.push(
          await tx.companyBankAccount.create({
            data: {
              companyProfileId: profile.id,
              holderName: String(b.holderName).trim(),
              accountType: Object.values(CompanyBankAccountType).includes(b.accountType)
                ? b.accountType
                : CompanyBankAccountType.CURRENT,
              bankName: String(b.bankName).trim(),
              branchName: b.branchName ? String(b.branchName).trim() : null,
              branchAddress: b.branchAddress ? String(b.branchAddress).trim() : null,
              accountNumberCiphertext: ciphertext,
              accountNumberLast4: last4,
              ifsc: b.ifsc ? normalizeIdentifier(b.ifsc) : null,
              micr: b.micr ? String(b.micr).trim() : null,
              swift: b.swift ? String(b.swift).trim() : null,
              upiId: b.upiId ? String(b.upiId).trim() : null,
              paymentQrImageUrl: b.paymentQrImageUrl ? String(b.paymentQrImageUrl).trim() : null,
              isDefault: Boolean(b.isDefault),
              isActive: b.isActive !== false,
            },
          }),
        )
      }
      await tx.companyProfile.update({ where: { id: profile.id }, data: { updatedById: req.user!.id } })
      return created
    })

    logSecurityAudit({
      userId: req.user!.id,
      role: req.user!.role,
      actionType: 'company_bank_accounts_updated',
      entityType: 'CompanyBankAccount',
      entityId: profile.id,
      summary: `Updated ${rows.length} bank account(s) (numbers never logged)`,
      req,
    })

    const next = await resolveCompanyProfile()
    res.json(serializeProfileForApi(next!).bankAccounts)
  } catch (error) {
    if (error instanceof CompanyCryptoError) {
      return res.status(503).json({ error: error.message })
    }
    sendErrorResponse(res, 500, error)
  }
})

/** POST /bank/:id/reveal — Admin only; audited */
router.post(
  '/bank/:id/reveal',
  authenticate,
  authorize(UserRole.ADMIN),
  [param('id').isString().notEmpty()],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req)
      if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() })
      if (!isCompanyEncryptionConfigured()) {
        return res.status(503).json({ error: 'COMPANY_FIELD_ENCRYPTION_KEY is not configured' })
      }
      const bank = await prisma.companyBankAccount.findUnique({ where: { id: req.params.id } })
      if (!bank || !bank.accountNumberCiphertext) {
        return res.status(404).json({ error: 'Bank account or number not found' })
      }
      const accountNumber = decryptCompanySecret(bank.accountNumberCiphertext)
      logSecurityAudit({
        userId: req.user!.id,
        role: req.user!.role,
        actionType: 'company_bank_account_revealed',
        entityType: 'CompanyBankAccount',
        entityId: bank.id,
        summary: `Revealed account ending ${bank.accountNumberLast4 ?? '????'}`,
        req,
      })
      res.json({ id: bank.id, accountNumber })
    } catch (error) {
      if (error instanceof CompanyCryptoError) {
        return res.status(503).json({ error: error.message })
      }
      sendErrorResponse(res, 500, error)
    }
  },
)

export default router

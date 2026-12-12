import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Building2, Eye, EyeOff, History, Lock, Plus, Save, Trash2 } from 'lucide-react'
import axiosInstance, { getFriendlyApiErrorMessage } from '../utils/axios'
import { useAuth } from '../contexts/AuthContext'
import { UserRole } from '../types'
import { ROUTE_ROLES } from '../constants/routeRoles'
import CompanyAssetField from '../components/companyDetails/CompanyAssetField'

type TabId =
  | 'identity'
  | 'addresses'
  | 'registration'
  | 'certificates'
  | 'bank'
  | 'contacts'
  | 'signatories'
  | 'branding'
  | 'defaults'
  | 'history'

type AddressDraft = {
  id?: string
  type: 'REGISTERED' | 'BRANCH' | 'WAREHOUSE' | 'SITE_OFFICE'
  line1: string
  line2: string
  line3: string
  city: string
  district: string
  state: string
  stateCode: string
  pin: string
  country: string
  mapsUrl: string
  isDefault: boolean
}

type CertificateDraft = {
  id?: string
  name: string
  number: string
  issuingAuthority: string
  issueDate: string
  expiryDate: string
  fileUrl: string
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'PENDING'
}

type SignatoryDraft = {
  id?: string
  name: string
  designation: string
  din: string
  signatureImageUrl: string
  authorityScopeText: string
  isActive: boolean
}

const TABS: { id: TabId; label: string }[] = [
  { id: 'identity', label: 'Identity' },
  { id: 'addresses', label: 'Addresses' },
  { id: 'registration', label: 'Registration' },
  { id: 'certificates', label: 'Certificates' },
  { id: 'bank', label: 'Bank Accounts' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'signatories', label: 'Signatories' },
  { id: 'branding', label: 'Branding' },
  { id: 'defaults', label: 'Document Defaults' },
  { id: 'history', label: 'History' },
]

const ADDRESS_TYPES: AddressDraft['type'][] = ['REGISTERED', 'BRANCH', 'WAREHOUSE', 'SITE_OFFICE']

const emptyAddress = (): AddressDraft => ({
  type: 'REGISTERED',
  line1: '',
  line2: '',
  line3: '',
  city: '',
  district: '',
  state: 'Kerala',
  stateCode: '32',
  pin: '',
  country: 'India',
  mapsUrl: '',
  isDefault: false,
})

const emptyCertificate = (): CertificateDraft => ({
  name: '',
  number: '',
  issuingAuthority: '',
  issueDate: '',
  expiryDate: '',
  fileUrl: '',
  status: 'ACTIVE',
})

const emptySignatory = (): SignatoryDraft => ({
  name: '',
  designation: '',
  din: '',
  signatureImageUrl: '',
  authorityScopeText: 'proposal, quote',
  isActive: true,
})

const inputClass =
  'w-full min-h-[40px] rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-input)] px-3 text-sm text-[color:var(--text-primary)] disabled:opacity-60'
const labelClass = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-[color:var(--text-muted)]'
const cardClass =
  'rounded-2xl border border-[color:var(--border-card)] bg-[color:var(--bg-card)] p-4 shadow-[var(--shadow-card)] sm:p-5'
const nestedCardClass = 'rounded-xl border border-[color:var(--border-default)] p-3 sm:p-4 space-y-3'

const BRANDING_ASSET_FIELDS: { key: string; label: string }[] = [
  { key: 'logoLightUrl', label: 'Logo (light)' },
  { key: 'logoDarkUrl', label: 'Logo (dark)' },
  { key: 'logoSquareUrl', label: 'Logo (square)' },
  { key: 'faviconUrl', label: 'Favicon' },
  { key: 'letterheadHeaderUrl', label: 'Letterhead header' },
  { key: 'letterheadFooterUrl', label: 'Letterhead footer' },
]

function Field({
  label,
  children,
  required,
}: {
  label: string
  children: ReactNode
  required?: boolean
}) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>
        {label}
        {required ? <span className="text-[color:var(--accent-red)]"> *</span> : null}
      </span>
      {children}
    </label>
  )
}

function isoDateInput(value: string | Date | null | undefined): string {
  if (!value) return ''
  const s = typeof value === 'string' ? value : value.toISOString()
  return s.slice(0, 10)
}

export default function CompanyDetails() {
  const { hasRole, user } = useAuth()
  const canEdit = hasRole([UserRole.ADMIN])
  const canView = hasRole([...ROUTE_ROLES.companyDetails])
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<TabId>('identity')
  const [identity, setIdentity] = useState<Record<string, string>>({})
  const [registration, setRegistration] = useState<Record<string, string>>({})
  const [contact, setContact] = useState<Record<string, string>>({})
  const [addresses, setAddresses] = useState<AddressDraft[]>([])
  const [certificates, setCertificates] = useState<CertificateDraft[]>([])
  const [signatories, setSignatories] = useState<SignatoryDraft[]>([])
  const [banks, setBanks] = useState<any[]>([])
  const [branding, setBranding] = useState<Record<string, string>>({})
  const [defaults, setDefaults] = useState<Record<string, string>>({})
  const [bumpVersion, setBumpVersion] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<string[]>([])

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['company-details'],
    queryFn: async () => {
      const res = await axiosInstance.get('/api/company-details')
      return res.data
    },
    enabled: canView,
  })

  const { data: history } = useQuery({
    queryKey: ['company-details-history'],
    queryFn: async () => {
      const res = await axiosInstance.get('/api/company-details/history')
      return res.data as any[]
    },
    enabled: canView && tab === 'history',
  })

  useEffect(() => {
    if (!data) return
    setIdentity({
      legalName: data.legalName ?? '',
      brandName: data.brandName ?? '',
      entityType: data.entityType ?? '',
      dateOfIncorporation: data.dateOfIncorporation?.slice?.(0, 10) ?? '',
      tagline: data.tagline ?? '',
      description: data.description ?? '',
    })
    setRegistration({
      gstin: data.registration?.gstin ?? '',
      cin: data.registration?.cin ?? '',
      pan: data.registration?.pan ?? '',
      tan: data.registration?.tan ?? '',
      udyamNumber: data.registration?.udyamNumber ?? '',
      mnreEmpanelmentId: data.registration?.mnreEmpanelmentId ?? '',
      epfNumber: data.registration?.epfNumber ?? '',
      esicNumber: data.registration?.esicNumber ?? '',
      professionalTaxNumber: data.registration?.professionalTaxNumber ?? '',
    })
    setContact({
      mainPhone: data.contact?.mainPhone ?? '',
      whatsapp: data.contact?.whatsapp ?? '',
      salesEmail: data.contact?.salesEmail ?? '',
      accountsEmail: data.contact?.accountsEmail ?? '',
      supportEmail: data.contact?.supportEmail ?? '',
      website: data.contact?.website ?? '',
      websiteUrl: data.contact?.websiteUrl ?? '',
      googleReviewUrl: data.contact?.googleReviewUrl ?? '',
    })
    setAddresses(
      (data.addresses ?? []).map((a: any) => ({
        id: a.id,
        type: a.type ?? 'REGISTERED',
        line1: a.line1 ?? '',
        line2: a.line2 ?? '',
        line3: a.line3 ?? '',
        city: a.city ?? '',
        district: a.district ?? '',
        state: a.state ?? '',
        stateCode: a.stateCode ?? '',
        pin: a.pin ?? '',
        country: a.country ?? 'India',
        mapsUrl: a.mapsUrl ?? '',
        isDefault: Boolean(a.isDefault),
      })),
    )
    setCertificates(
      (data.certificates ?? []).map((c: any) => ({
        id: c.id,
        name: c.name ?? '',
        number: c.number ?? '',
        issuingAuthority: c.issuingAuthority ?? '',
        issueDate: isoDateInput(c.issueDate),
        expiryDate: isoDateInput(c.expiryDate),
        fileUrl: c.fileUrl ?? '',
        status: c.status ?? 'ACTIVE',
      })),
    )
    setSignatories(
      (data.signatories ?? []).map((s: any) => ({
        id: s.id,
        name: s.name ?? '',
        designation: s.designation ?? '',
        din: s.din ?? '',
        signatureImageUrl: s.signatureImageUrl ?? '',
        authorityScopeText: Array.isArray(s.authorityScope)
          ? s.authorityScope.join(', ')
          : typeof s.authorityScope === 'string'
            ? s.authorityScope
            : '',
        isActive: s.isActive !== false,
      })),
    )
    setBanks(
      (data.bankAccounts ?? []).map((b: any) => ({
        ...b,
        accountNumber: '',
      })),
    )
    setBranding({
      logoLightUrl: data.branding?.logoLightUrl ?? '',
      logoDarkUrl: data.branding?.logoDarkUrl ?? '',
      logoSquareUrl: data.branding?.logoSquareUrl ?? '',
      faviconUrl: data.branding?.faviconUrl ?? '',
      letterheadHeaderUrl: data.branding?.letterheadHeaderUrl ?? '',
      letterheadFooterUrl: data.branding?.letterheadFooterUrl ?? '',
      documentFooterText: data.branding?.documentFooterText ?? '',
    })
    setDefaults({
      proposalPrefix: data.documentDefaults?.proposalPrefix ?? '',
      quotePrefix: data.documentDefaults?.quotePrefix ?? '',
      invoicePrefix: data.documentDefaults?.invoicePrefix ?? '',
      financialYearStart: String(data.documentDefaults?.financialYearStart ?? 4),
      currency: data.documentDefaults?.currency ?? 'INR',
      quoteValidityDays: String(data.documentDefaults?.quoteValidityDays ?? 30),
      paymentTerms: data.documentDefaults?.paymentTerms ?? '',
      warrantyText: data.documentDefaults?.warrantyText ?? '',
      standardTerms: data.documentDefaults?.standardTerms ?? '',
      disclaimerText: data.documentDefaults?.disclaimerText ?? '',
    })
  }, [data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['company-details'] })
    queryClient.invalidateQueries({ queryKey: ['company-details-history'] })
    queryClient.invalidateQueries({ queryKey: ['company-certificate-alerts'] })
  }

  const saveMutation = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: unknown }) => {
      const res = await axiosInstance.put(`/api/company-details/${path}`, body)
      return res.data
    },
    onSuccess: () => {
      setFieldErrors([])
      toast.success('Saved')
      invalidate()
    },
    onError: (err: unknown) => {
      const anyErr = err as { response?: { data?: { errors?: { msg: string }[]; error?: string } } }
      const errs = anyErr.response?.data?.errors?.map((e) => e.msg) ?? []
      setFieldErrors(errs.length ? errs : [getFriendlyApiErrorMessage(err)])
      toast.error(errs[0] || getFriendlyApiErrorMessage(err))
    },
  })

  const identityMutation = useMutation({
    mutationFn: async () => {
      const res = await axiosInstance.patch('/api/company-details/identity', {
        ...identity,
        bumpVersion,
      })
      return res.data
    },
    onSuccess: () => {
      setFieldErrors([])
      setBumpVersion(false)
      toast.success('Identity saved')
      invalidate()
    },
    onError: (err: unknown) => {
      toast.error(getFriendlyApiErrorMessage(err))
    },
  })

  const lastUpdated = useMemo(() => {
    if (!data) return null
    const when = data.updatedAt ? new Date(data.updatedAt).toLocaleString() : '—'
    const who = data.updatedBy?.name || data.updatedBy?.email || '—'
    return { when, who }
  }, [data])

  if (!canView) {
    return (
      <div className="zenith-root mx-auto max-w-lg px-4 py-10 text-center">
        <p className="text-sm text-[color:var(--text-secondary)]">You do not have access to Company Details.</p>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="zenith-root px-4 py-10 text-sm text-[color:var(--text-muted)]">Loading company details…</div>
    )
  }

  if (error || !data) {
    return (
      <div className="zenith-root mx-auto max-w-lg px-4 py-10">
        <p className="text-sm text-[color:var(--accent-red)]">{getFriendlyApiErrorMessage(error)}</p>
        <button type="button" className="mt-3 text-sm font-semibold text-[color:var(--accent-gold)]" onClick={() => refetch()}>
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="zenith-root zenith-animated-bg min-h-[calc(100dvh-5rem)] w-full pb-10">
      <div className="mx-auto w-full max-w-5xl px-3 pt-4 sm:px-5 sm:pt-5">
        <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--accent-gold-border)] bg-[color:var(--accent-gold-muted)]">
              <Building2 className="h-5 w-5 text-[color:var(--accent-gold)]" aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[color:var(--text-muted)]">Settings</p>
              <h1 className="zenith-display text-xl font-bold tracking-tight text-[color:var(--text-primary)] sm:text-2xl">
                Company Details
              </h1>
              <p className="mt-0.5 text-sm text-[color:var(--text-secondary)]">
                Source of truth for proposals, letters, and invoices
                {!canEdit ? ' · view only' : ''}
              </p>
            </div>
          </div>
          {lastUpdated ? (
            <p className="text-xs text-[color:var(--text-muted)] sm:text-right">
              Last updated by <span className="font-semibold text-[color:var(--text-secondary)]">{lastUpdated.who}</span>
              <br />
              {lastUpdated.when}
            </p>
          ) : null}
        </header>

        {!data.encryptionConfigured && canEdit ? (
          <div className="mb-4 rounded-xl border border-[color:var(--accent-gold-border)] bg-[color:var(--accent-gold-muted)] px-3 py-2 text-xs text-[color:var(--text-primary)]">
            Set <code className="font-mono">COMPANY_FIELD_ENCRYPTION_KEY</code> on the API to store or reveal bank account numbers.
          </div>
        ) : null}

        {fieldErrors.length ? (
          <div className="mb-4 rounded-xl border border-[color:var(--accent-red-border)] bg-[color:var(--accent-red-muted)] px-3 py-2 text-sm text-[color:var(--text-primary)]">
            <ul className="list-disc pl-4">
              {fieldErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mb-4 flex gap-1 overflow-x-auto pb-1 [-webkit-overflow-scrolling:touch]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wide transition-colors ${
                tab === t.id
                  ? 'bg-[color:var(--accent-gold)] text-[color:var(--text-inverse)]'
                  : 'border border-[color:var(--border-default)] text-[color:var(--text-secondary)] hover:text-[color:var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className={cardClass}>
          {tab === 'identity' ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Legal name">
                  <input className={inputClass} disabled={!canEdit} value={identity.legalName} onChange={(e) => setIdentity((s) => ({ ...s, legalName: e.target.value }))} />
                </Field>
                <Field label="Brand name">
                  <input className={inputClass} disabled={!canEdit} value={identity.brandName} onChange={(e) => setIdentity((s) => ({ ...s, brandName: e.target.value }))} />
                </Field>
                <Field label="Entity type">
                  <input className={inputClass} disabled={!canEdit} value={identity.entityType} onChange={(e) => setIdentity((s) => ({ ...s, entityType: e.target.value }))} />
                </Field>
                <Field label="Date of incorporation">
                  <input type="date" className={inputClass} disabled={!canEdit} value={identity.dateOfIncorporation} onChange={(e) => setIdentity((s) => ({ ...s, dateOfIncorporation: e.target.value }))} />
                </Field>
                <Field label="Tagline">
                  <input className={inputClass} disabled={!canEdit} value={identity.tagline} onChange={(e) => setIdentity((s) => ({ ...s, tagline: e.target.value }))} />
                </Field>
              </div>
              <Field label="Description">
                <textarea className={`${inputClass} min-h-[88px] py-2`} disabled={!canEdit} value={identity.description} onChange={(e) => setIdentity((s) => ({ ...s, description: e.target.value }))} />
              </Field>
              {canEdit ? (
                <label className="flex items-center gap-2 text-sm text-[color:var(--text-secondary)]">
                  <input type="checkbox" checked={bumpVersion} onChange={(e) => setBumpVersion(e.target.checked)} />
                  Create a new effective-dated version (archives current identity)
                </label>
              ) : null}
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => identityMutation.mutate()}
                  disabled={identityMutation.isPending}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]"
                >
                  <Save className="h-4 w-4" /> Save identity
                </button>
              ) : null}
            </div>
          ) : null}

          {tab === 'registration' ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {(['gstin', 'cin', 'pan', 'tan', 'udyamNumber', 'mnreEmpanelmentId', 'epfNumber', 'esicNumber', 'professionalTaxNumber'] as const).map((k) => (
                  <Field key={k} label={k}>
                    <input className={inputClass} disabled={!canEdit} value={registration[k] ?? ''} onChange={(e) => setRegistration((s) => ({ ...s, [k]: e.target.value }))} />
                  </Field>
                ))}
              </div>
              {canEdit ? (
                <button type="button" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]" onClick={() => saveMutation.mutate({ path: 'registration', body: registration })}>
                  <Save className="h-4 w-4" /> Save registration
                </button>
              ) : null}
            </div>
          ) : null}

          {tab === 'contacts' ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {Object.keys(contact).map((k) => (
                  <Field key={k} label={k}>
                    <input className={inputClass} disabled={!canEdit} value={contact[k]} onChange={(e) => setContact((s) => ({ ...s, [k]: e.target.value }))} />
                  </Field>
                ))}
              </div>
              {canEdit ? (
                <button type="button" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]" onClick={() => saveMutation.mutate({ path: 'contact', body: contact })}>
                  <Save className="h-4 w-4" /> Save contacts
                </button>
              ) : null}
            </div>
          ) : null}

          {tab === 'addresses' ? (
            <div className="space-y-4">
              {addresses.length === 0 ? (
                <p className="text-sm text-[color:var(--text-muted)]">No addresses yet.</p>
              ) : null}
              {addresses.map((a, idx) => (
                <div key={a.id ?? `addr-${idx}`} className={nestedCardClass}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[color:var(--text-primary)]">
                      Address {idx + 1}
                      {a.isDefault ? (
                        <span className="ml-2 text-[11px] font-bold uppercase text-[color:var(--accent-gold)]">Default</span>
                      ) : null}
                    </p>
                    {canEdit ? (
                      <button
                        type="button"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[color:var(--accent-red-border)] px-3 text-xs font-semibold text-[color:var(--accent-red)]"
                        onClick={() => setAddresses((rows) => rows.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Type" required>
                      <select
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.type}
                        onChange={(e) =>
                          setAddresses((rows) =>
                            rows.map((r, i) =>
                              i === idx ? { ...r, type: e.target.value as AddressDraft['type'] } : r,
                            ),
                          )
                        }
                      >
                        {ADDRESS_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t.split('_').join(' ')}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Maps URL">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.mapsUrl}
                        placeholder="https://maps.google.com/…"
                        onChange={(e) =>
                          setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, mapsUrl: e.target.value } : r)))
                        }
                      />
                    </Field>
                  </div>
                  <Field label="Address line 1" required>
                    <input
                      className={inputClass}
                      disabled={!canEdit}
                      value={a.line1}
                      placeholder="Street address, building, etc."
                      onChange={(e) =>
                        setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, line1: e.target.value } : r)))
                      }
                    />
                  </Field>
                  <Field label="Address line 2">
                    <input
                      className={inputClass}
                      disabled={!canEdit}
                      value={a.line2}
                      placeholder="Area, landmark, etc."
                      onChange={(e) =>
                        setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, line2: e.target.value } : r)))
                      }
                    />
                  </Field>
                  <Field label="Address line 3">
                    <input
                      className={inputClass}
                      disabled={!canEdit}
                      value={a.line3}
                      onChange={(e) =>
                        setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, line3: e.target.value } : r)))
                      }
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Field label="City" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.city}
                        onChange={(e) =>
                          setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, city: e.target.value } : r)))
                        }
                      />
                    </Field>
                    <Field label="District">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.district}
                        onChange={(e) =>
                          setAddresses((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, district: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <Field label="State" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.state}
                        onChange={(e) =>
                          setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, state: e.target.value } : r)))
                        }
                      />
                    </Field>
                    <Field label="GST state code" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.stateCode}
                        placeholder="32"
                        maxLength={2}
                        onChange={(e) =>
                          setAddresses((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, stateCode: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <Field label="PIN" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.pin}
                        placeholder="682019"
                        maxLength={6}
                        onChange={(e) =>
                          setAddresses((rows) => rows.map((r, i) => (i === idx ? { ...r, pin: e.target.value } : r)))
                        }
                      />
                    </Field>
                    <Field label="Country" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={a.country}
                        onChange={(e) =>
                          setAddresses((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, country: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-[color:var(--text-secondary)]">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={a.isDefault}
                      onChange={(e) =>
                        setAddresses((rows) =>
                          rows.map((r, i) => ({
                            ...r,
                            isDefault: i === idx ? e.target.checked : e.target.checked ? false : r.isDefault,
                          })),
                        )
                      }
                    />
                    Default address
                  </label>
                </div>
              ))}
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[color:var(--border-default)] px-4 text-sm font-semibold"
                    onClick={() =>
                      setAddresses((rows) => [
                        ...rows,
                        { ...emptyAddress(), isDefault: rows.length === 0, type: rows.length === 0 ? 'REGISTERED' : 'BRANCH' },
                      ])
                    }
                  >
                    <Plus className="h-4 w-4" /> Add address
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]"
                    onClick={() => {
                      for (const a of addresses) {
                        if (!a.line1.trim() || !a.city.trim() || !a.state.trim() || !a.stateCode.trim() || !a.pin.trim()) {
                          toast.error('Each address needs line 1, city, state, state code, and PIN')
                          return
                        }
                      }
                      saveMutation.mutate({
                        path: 'addresses',
                        body: {
                          addresses: addresses.map((a) => ({
                            type: a.type,
                            line1: a.line1,
                            line2: a.line2 || null,
                            line3: a.line3 || null,
                            city: a.city,
                            district: a.district || null,
                            state: a.state,
                            stateCode: a.stateCode,
                            pin: a.pin,
                            country: a.country || 'India',
                            mapsUrl: a.mapsUrl || null,
                            isDefault: a.isDefault,
                          })),
                        },
                      })
                    }}
                  >
                    <Save className="h-4 w-4" /> Save addresses
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'certificates' ? (
            <div className="space-y-4">
              {certificates.length === 0 ? (
                <p className="text-sm text-[color:var(--text-muted)]">No certificates yet.</p>
              ) : null}
              {certificates.map((c, idx) => (
                <div key={c.id ?? `cert-${idx}`} className={nestedCardClass}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[color:var(--text-primary)]">Certificate {idx + 1}</p>
                    {canEdit ? (
                      <button
                        type="button"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[color:var(--accent-red-border)] px-3 text-xs font-semibold text-[color:var(--accent-red)]"
                        onClick={() => setCertificates((rows) => rows.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={c.name}
                        onChange={(e) =>
                          setCertificates((rows) => rows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                        }
                      />
                    </Field>
                    <Field label="Number">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={c.number}
                        onChange={(e) =>
                          setCertificates((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, number: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <Field label="Issuing authority">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={c.issuingAuthority}
                        onChange={(e) =>
                          setCertificates((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, issuingAuthority: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <Field label="Status">
                      <select
                        className={inputClass}
                        disabled={!canEdit}
                        value={c.status}
                        onChange={(e) =>
                          setCertificates((rows) =>
                            rows.map((r, i) =>
                              i === idx ? { ...r, status: e.target.value as CertificateDraft['status'] } : r,
                            ),
                          )
                        }
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="PENDING">PENDING</option>
                        <option value="EXPIRED">EXPIRED</option>
                        <option value="REVOKED">REVOKED</option>
                      </select>
                    </Field>
                    <Field label="Issue date">
                      <input
                        type="date"
                        className={inputClass}
                        disabled={!canEdit}
                        value={c.issueDate}
                        onChange={(e) =>
                          setCertificates((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, issueDate: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <Field label="Expiry date">
                      <input
                        type="date"
                        className={inputClass}
                        disabled={!canEdit}
                        value={c.expiryDate}
                        onChange={(e) =>
                          setCertificates((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <CompanyAssetField
                      label="Certificate file"
                      value={c.fileUrl}
                      canEdit={canEdit}
                      purpose="certificate"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(url) =>
                        setCertificates((rows) =>
                          rows.map((r, i) => (i === idx ? { ...r, fileUrl: url } : r)),
                        )
                      }
                    />
                  </div>
                </div>
              ))}
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[color:var(--border-default)] px-4 text-sm font-semibold"
                    onClick={() => setCertificates((rows) => [...rows, emptyCertificate()])}
                  >
                    <Plus className="h-4 w-4" /> Add certificate
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]"
                    onClick={() => {
                      for (const c of certificates) {
                        if (!c.name.trim()) {
                          toast.error('Each certificate needs a name')
                          return
                        }
                      }
                      saveMutation.mutate({
                        path: 'certificates',
                        body: {
                          certificates: certificates.map((c) => ({
                            name: c.name,
                            number: c.number || null,
                            issuingAuthority: c.issuingAuthority || null,
                            issueDate: c.issueDate || null,
                            expiryDate: c.expiryDate || null,
                            fileUrl: c.fileUrl || null,
                            status: c.status,
                          })),
                        },
                      })
                    }}
                  >
                    <Save className="h-4 w-4" /> Save certificates
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'signatories' ? (
            <div className="space-y-4">
              {signatories.length === 0 ? (
                <p className="text-sm text-[color:var(--text-muted)]">No signatories yet.</p>
              ) : null}
              {signatories.map((s, idx) => (
                <div key={s.id ?? `sig-${idx}`} className={nestedCardClass}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[color:var(--text-primary)]">Signatory {idx + 1}</p>
                    {canEdit ? (
                      <button
                        type="button"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[color:var(--accent-red-border)] px-3 text-xs font-semibold text-[color:var(--accent-red)]"
                        onClick={() => setSignatories((rows) => rows.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name" required>
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={s.name}
                        onChange={(e) =>
                          setSignatories((rows) => rows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                        }
                      />
                    </Field>
                    <Field label="Designation">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={s.designation}
                        onChange={(e) =>
                          setSignatories((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, designation: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                    <Field label="DIN">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={s.din}
                        onChange={(e) =>
                          setSignatories((rows) => rows.map((r, i) => (i === idx ? { ...r, din: e.target.value } : r)))
                        }
                      />
                    </Field>
                    <CompanyAssetField
                      label="Signature image"
                      value={s.signatureImageUrl}
                      canEdit={canEdit}
                      purpose="signature"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={(url) =>
                        setSignatories((rows) =>
                          rows.map((r, i) => (i === idx ? { ...r, signatureImageUrl: url } : r)),
                        )
                      }
                    />
                    <Field label="Authority scope">
                      <input
                        className={inputClass}
                        disabled={!canEdit}
                        value={s.authorityScopeText}
                        placeholder="proposal, quote, invoice"
                        onChange={(e) =>
                          setSignatories((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, authorityScopeText: e.target.value } : r)),
                          )
                        }
                      />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-[color:var(--text-secondary)]">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={s.isActive}
                      onChange={(e) =>
                        setSignatories((rows) =>
                          rows.map((r, i) => (i === idx ? { ...r, isActive: e.target.checked } : r)),
                        )
                      }
                    />
                    Active
                  </label>
                </div>
              ))}
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[color:var(--border-default)] px-4 text-sm font-semibold"
                    onClick={() => setSignatories((rows) => [...rows, emptySignatory()])}
                  >
                    <Plus className="h-4 w-4" /> Add signatory
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]"
                    onClick={() => {
                      for (const s of signatories) {
                        if (!s.name.trim()) {
                          toast.error('Each signatory needs a name')
                          return
                        }
                      }
                      saveMutation.mutate({
                        path: 'signatories',
                        body: {
                          signatories: signatories.map((s) => ({
                            name: s.name,
                            designation: s.designation || null,
                            din: s.din || null,
                            signatureImageUrl: s.signatureImageUrl || null,
                            authorityScope: s.authorityScopeText
                              .split(',')
                              .map((x) => x.trim())
                              .filter(Boolean),
                            isActive: s.isActive,
                          })),
                        },
                      })
                    }}
                  >
                    <Save className="h-4 w-4" /> Save signatories
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'bank' ? (
            <div className="space-y-4">
              {banks.map((b, idx) => (
                <div key={b.id ?? idx} className="rounded-xl border border-[color:var(--border-default)] p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Holder name">
                      <input className={inputClass} disabled={!canEdit} value={b.holderName ?? ''} onChange={(e) => setBanks((rows) => rows.map((r, i) => (i === idx ? { ...r, holderName: e.target.value } : r)))} />
                    </Field>
                    <Field label="Bank name">
                      <input className={inputClass} disabled={!canEdit} value={b.bankName ?? ''} onChange={(e) => setBanks((rows) => rows.map((r, i) => (i === idx ? { ...r, bankName: e.target.value } : r)))} />
                    </Field>
                    <Field label="IFSC">
                      <input className={inputClass} disabled={!canEdit} value={b.ifsc ?? ''} onChange={(e) => setBanks((rows) => rows.map((r, i) => (i === idx ? { ...r, ifsc: e.target.value } : r)))} />
                    </Field>
                    <Field label="Account type">
                      <select className={inputClass} disabled={!canEdit} value={b.accountType ?? 'CURRENT'} onChange={(e) => setBanks((rows) => rows.map((r, i) => (i === idx ? { ...r, accountType: e.target.value } : r)))}>
                        <option value="CURRENT">CURRENT</option>
                        <option value="SAVINGS">SAVINGS</option>
                        <option value="OTHER">OTHER</option>
                      </select>
                    </Field>
                    <Field label="Account number">
                      <div className="flex gap-2">
                        <input
                          className={inputClass}
                          disabled={!canEdit}
                          placeholder={b.accountNumberMasked || '••••'}
                          value={revealed[b.id] ?? b.accountNumber ?? ''}
                          onChange={(e) => setBanks((rows) => rows.map((r, i) => (i === idx ? { ...r, accountNumber: e.target.value } : r)))}
                          autoComplete="off"
                        />
                        {canEdit && b.id && b.hasAccountNumber ? (
                          <button
                            type="button"
                            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[color:var(--border-default)] px-3 text-xs font-semibold"
                            onClick={async () => {
                              if (revealed[b.id]) {
                                setRevealed((s) => {
                                  const n = { ...s }
                                  delete n[b.id]
                                  return n
                                })
                                return
                              }
                              try {
                                const res = await axiosInstance.post(`/api/company-details/bank/${b.id}/reveal`)
                                setRevealed((s) => ({ ...s, [b.id]: res.data.accountNumber }))
                                toast.success('Revealed (audit logged)')
                              } catch (err) {
                                toast.error(getFriendlyApiErrorMessage(err))
                              }
                            }}
                            title="Reveal (Admin, audited)"
                          >
                            {revealed[b.id] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        ) : (
                          <span className="inline-flex min-h-[40px] items-center px-2 text-[color:var(--text-muted)]" title="Masked">
                            <Lock className="h-4 w-4" />
                          </span>
                        )}
                      </div>
                    </Field>
                    <CompanyAssetField
                      label="Payment QR image"
                      value={b.paymentQrImageUrl ?? ''}
                      canEdit={canEdit}
                      purpose="bank-qr"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(url) =>
                        setBanks((rows) =>
                          rows.map((r, i) => (i === idx ? { ...r, paymentQrImageUrl: url } : r)),
                        )
                      }
                    />
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-xs text-[color:var(--text-secondary)]">
                    <input type="checkbox" disabled={!canEdit} checked={Boolean(b.isDefault)} onChange={(e) => setBanks((rows) => rows.map((r, i) => (i === idx ? { ...r, isDefault: e.target.checked } : r)))} />
                    Default account
                  </label>
                </div>
              ))}
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-xl border border-[color:var(--border-default)] px-3 py-2 text-sm font-semibold"
                    onClick={() =>
                      setBanks((rows) => [
                        ...rows,
                        {
                          holderName: data.legalName,
                          bankName: '',
                          accountType: 'CURRENT',
                          ifsc: '',
                          accountNumber: '',
                          paymentQrImageUrl: '',
                          isDefault: rows.length === 0,
                          isActive: true,
                        },
                      ])
                    }
                  >
                    Add account
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]"
                    onClick={() =>
                      saveMutation.mutate({
                        path: 'bank-accounts',
                        body: {
                          bankAccounts: banks.map((b) => ({
                            id: b.id,
                            holderName: b.holderName,
                            bankName: b.bankName,
                            accountType: b.accountType,
                            branchName: b.branchName,
                            branchAddress: b.branchAddress,
                            ifsc: b.ifsc,
                            micr: b.micr,
                            swift: b.swift,
                            upiId: b.upiId,
                            paymentQrImageUrl: b.paymentQrImageUrl,
                            isDefault: b.isDefault,
                            isActive: b.isActive !== false,
                            accountNumber: b.accountNumber || undefined,
                          })),
                        },
                      })
                    }
                  >
                    <Save className="h-4 w-4" /> Save bank accounts
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'branding' ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {BRANDING_ASSET_FIELDS.map(({ key, label }) => (
                  <CompanyAssetField
                    key={key}
                    label={label}
                    value={branding[key] ?? ''}
                    canEdit={canEdit}
                    purpose="branding"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml,image/x-icon"
                    onChange={(url) => setBranding((s) => ({ ...s, [key]: url }))}
                  />
                ))}
                <Field label="Document footer text">
                  <textarea
                    className={`${inputClass} min-h-[72px] py-2`}
                    disabled={!canEdit}
                    value={branding.documentFooterText ?? ''}
                    onChange={(e) => setBranding((s) => ({ ...s, documentFooterText: e.target.value }))}
                  />
                </Field>
              </div>
              {canEdit ? (
                <button type="button" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]" onClick={() => saveMutation.mutate({ path: 'branding', body: branding })}>
                  <Save className="h-4 w-4" /> Save branding
                </button>
              ) : null}
            </div>
          ) : null}

          {tab === 'defaults' ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {(['proposalPrefix', 'quotePrefix', 'invoicePrefix', 'financialYearStart', 'currency', 'quoteValidityDays'] as const).map((k) => (
                  <Field key={k} label={k}>
                    <input className={inputClass} disabled={!canEdit} value={defaults[k] ?? ''} onChange={(e) => setDefaults((s) => ({ ...s, [k]: e.target.value }))} />
                  </Field>
                ))}
              </div>
              {(['paymentTerms', 'warrantyText', 'standardTerms', 'disclaimerText'] as const).map((k) => (
                <Field key={k} label={k}>
                  <textarea className={`${inputClass} min-h-[72px] py-2`} disabled={!canEdit} value={defaults[k] ?? ''} onChange={(e) => setDefaults((s) => ({ ...s, [k]: e.target.value }))} />
                </Field>
              ))}
              {canEdit ? (
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--accent-gold)] px-4 text-sm font-extrabold text-[color:var(--text-inverse)]"
                  onClick={() =>
                    saveMutation.mutate({
                      path: 'document-defaults',
                      body: {
                        ...defaults,
                        financialYearStart: Number(defaults.financialYearStart) || 4,
                        quoteValidityDays: Number(defaults.quoteValidityDays) || 30,
                      },
                    })
                  }
                >
                  <Save className="h-4 w-4" /> Save defaults
                </button>
              ) : null}
            </div>
          ) : null}

          {tab === 'history' ? (
            <div className="space-y-2">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[color:var(--text-primary)]">
                <History className="h-4 w-4" /> Profile versions
              </div>
              {(history ?? []).length === 0 ? (
                <p className="text-sm text-[color:var(--text-muted)]">No history yet.</p>
              ) : (
                <ul className="divide-y divide-[color:var(--border-default)]">
                  {(history ?? []).map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div>
                        <div className="font-semibold text-[color:var(--text-primary)]">
                          {h.legalName} {h.isCurrent ? <span className="text-[color:var(--accent-gold)]">(current)</span> : null}
                        </div>
                        <div className="text-xs text-[color:var(--text-muted)]">
                          Effective {String(h.effectiveFrom).slice(0, 10)}
                          {h.effectiveTo ? ` → ${String(h.effectiveTo).slice(0, 10)}` : ' → present'}
                        </div>
                      </div>
                      <div className="text-xs text-[color:var(--text-muted)]">
                        {h.updatedBy?.name || '—'} · {h.updatedAt ? new Date(h.updatedAt).toLocaleString() : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        <p className="mt-4 text-[11px] text-[color:var(--text-muted)]">
          Signed in as {user?.name} ({user?.role}). Bank account reveals and changes are written to Audit &amp; Security.
        </p>
      </div>
    </div>
  )
}
